const logger = require("../utils/logger");
const { BUSINESS_CONFIG_FILE, MODE_RULE_BASED, MODE_HYBRID, MODE_AI_ENHANCED } = require("../utils/constants");
const { isConnected } = require("../utils/db");
const { createCollection } = require("./contentStore");
const BusinessConfig = require("../models/BusinessConfig");
const ContentCollection = require("../models/ContentCollection");
const {
  DEFAULT_COMPANY,
  DEFAULT_WELCOME,
  DEFAULT_SOCIAL_LINKS,
  DEFAULT_CHANNEL_LINKS,
  RETIRED_COMPANY_VALUES,
  RETIRED_LINKS,
  RETIRED_WELCOME_PREFIXES,
} = require("../config/companyDefaults");

const CONFIG_KEY = "business_config";
const LEGACY_CONFIG_KEY = "ariiti_tech_config";

const DEFAULT_CONFIG = {
  company: DEFAULT_COMPANY,
  welcomeMessages: DEFAULT_WELCOME,
  socialLinks: DEFAULT_SOCIAL_LINKS,
  channelLinks: DEFAULT_CHANNEL_LINKS,
  menuVisibility: {
    about: true,
    services: true,
    portfolio: true,
    team: true,
    contact: true,
    support: true,
    announcements: true,
    products: true,
    request_service: true,
    channels: true,
    languages: true,
    verify_media: true,
  },
  operatingMode: MODE_HYBRID,
  aiConfig: {
    provider: "gemini",
    model: "gemini-2.5-flash",
    enabled: true,
    temperature: 0.3,
    timeoutMs: 8000,
  },
  notificationPreferences: {
    activityFeed: true,
  },
};

/** Drop links that earlier versions shipped but that do not lead to the company. */
function normalizeLinks(saved, defaults) {
  if (!Array.isArray(saved)) return structuredClone(defaults);
  const kept = saved.filter((link) => !RETIRED_LINKS.includes(link.url));
  if (kept.length === saved.length) return kept;
  const missing = defaults.filter((link) => !kept.some((k) => k.url === link.url));
  return [...structuredClone(missing), ...kept];
}

/**
 * Bring saved configuration up to date: add fields introduced later and replace
 * values an earlier version shipped by mistake. Edited values are kept.
 */
function normalizeConfig(saved) {
  const source = saved && typeof saved === "object" ? saved : {};
  const defaults = structuredClone(DEFAULT_CONFIG);

  const company = { ...defaults.company, ...(source.company || {}) };
  for (const [field, retired] of Object.entries(RETIRED_COMPANY_VALUES)) {
    if (retired.includes(company[field])) company[field] = defaults.company[field];
  }

  const welcomeMessages = { ...defaults.welcomeMessages, ...(source.welcomeMessages || {}) };
  for (const [lang, prefix] of Object.entries(RETIRED_WELCOME_PREFIXES)) {
    if (!welcomeMessages[lang] || welcomeMessages[lang].startsWith(prefix)) {
      welcomeMessages[lang] = defaults.welcomeMessages[lang];
    }
  }

  return {
    ...defaults,
    ...source,
    company,
    welcomeMessages,
    socialLinks: normalizeLinks(source.socialLinks, defaults.socialLinks),
    channelLinks: normalizeLinks(source.channelLinks, defaults.channelLinks),
    menuVisibility: { ...defaults.menuVisibility, ...(source.menuVisibility || {}) },
    aiConfig: { ...defaults.aiConfig, ...(source.aiConfig || {}) },
    notificationPreferences: { ...defaults.notificationPreferences, ...(source.notificationPreferences || {}) },
  };
}

const store = createCollection(CONFIG_KEY, BUSINESS_CONFIG_FILE, DEFAULT_CONFIG, { normalize: normalizeConfig });

function getConfig() {
  return store.get();
}

function saveConfig(newConfig) {
  store.set(newConfig);
  logger.info("Business configuration saved.");
  return newConfig;
}

async function updateCompanyProfile(updates) {
  const current = getConfig();
  current.company = { ...current.company, ...updates };
  return saveConfig(current);
}

function getWelcomeMessage(lang = "english") {
  const messages = getConfig().welcomeMessages;
  const normalized = (lang || "english").toLowerCase();
  if (normalized === "oromo" || normalized === "om") return messages.oromo || messages.english;
  if (normalized === "amharic" || normalized === "am") return messages.amharic || messages.english;
  return messages.english;
}

function updateWelcomeMessage(lang, text) {
  const current = getConfig();
  const normalized = (lang || "english").toLowerCase();
  if (normalized.startsWith("or") || normalized === "om") current.welcomeMessages.oromo = text;
  else if (normalized.startsWith("am")) current.welcomeMessages.amharic = text;
  else current.welcomeMessages.english = text;
  saveConfig(current);
  return current.welcomeMessages;
}

function upsertLink(listName, name, url, icon) {
  const current = getConfig();
  current[listName] = current[listName].filter((link) => link.name.toLowerCase() !== name.toLowerCase());
  current[listName].push({ name, url, icon });
  saveConfig(current);
  return current[listName];
}

function removeLink(listName, name) {
  const current = getConfig();
  current[listName] = current[listName].filter((link) => link.name.toLowerCase() !== name.toLowerCase());
  saveConfig(current);
  return current[listName];
}

const getSocialLinks = () => getConfig().socialLinks;
const addSocialLink = (name, url, icon = "") => upsertLink("socialLinks", name, url, icon);
const removeSocialLink = (name) => removeLink("socialLinks", name);
const getChannelLinks = () => getConfig().channelLinks;
const addChannelLink = (name, url, icon = "") => upsertLink("channelLinks", name, url, icon);
const removeChannelLink = (name) => removeLink("channelLinks", name);

function getMenuVisibility() {
  return getConfig().menuVisibility;
}

function toggleMenuSection(sectionKey) {
  const current = getConfig();
  if (!(sectionKey in DEFAULT_CONFIG.menuVisibility)) return null;
  current.menuVisibility[sectionKey] = !current.menuVisibility[sectionKey];
  saveConfig(current);
  return current.menuVisibility[sectionKey];
}

function toggleActivityFeed() {
  const current = getConfig();
  current.notificationPreferences.activityFeed = !current.notificationPreferences.activityFeed;
  saveConfig(current);
  return current.notificationPreferences.activityFeed;
}

/**
 * Earlier versions kept only the company profile and the operating mode in
 * MongoDB. Import that record once, before the full configuration is stored.
 */
async function importLegacyConfig() {
  if (!isConnected()) return;
  try {
    if (await ContentCollection.exists({ key: CONFIG_KEY })) return;
    const legacy = await BusinessConfig.findOne({ key: LEGACY_CONFIG_KEY }).lean();
    if (!legacy || !legacy.company) return;

    const current = getConfig();
    saveConfig(
      normalizeConfig({
        ...current,
        company: { ...current.company, ...legacy.company },
        operatingMode: legacy.operatingMode || current.operatingMode,
      })
    );
    logger.info("Imported the company profile saved by an earlier version.");
  } catch (err) {
    logger.warn(`Could not import the earlier company profile: ${err.message}`);
  }
}

function getOperatingMode() {
  return getConfig().operatingMode || MODE_RULE_BASED;
}

function setOperatingMode(mode) {
  const allowed = [MODE_RULE_BASED, MODE_HYBRID, MODE_AI_ENHANCED];
  if (!allowed.includes(mode)) {
    throw new Error(`Invalid operating mode: ${mode}. Allowed: ${allowed.join(", ")}`);
  }
  const current = getConfig();
  current.operatingMode = mode;
  current.aiConfig.enabled = mode !== MODE_RULE_BASED;
  saveConfig(current);
  logger.info(`Operating mode set to: ${mode}`);
  return current;
}

function updateAIConfig(aiUpdates) {
  const current = getConfig();
  current.aiConfig = { ...current.aiConfig, ...aiUpdates };
  return saveConfig(current);
}

module.exports = {
  getConfig,
  saveConfig,
  normalizeConfig,
  updateCompanyProfile,
  getWelcomeMessage,
  updateWelcomeMessage,
  getSocialLinks,
  addSocialLink,
  removeSocialLink,
  getChannelLinks,
  addChannelLink,
  removeChannelLink,
  getMenuVisibility,
  toggleMenuSection,
  toggleActivityFeed,
  importLegacyConfig,
  getOperatingMode,
  setOperatingMode,
  updateAIConfig,
};
