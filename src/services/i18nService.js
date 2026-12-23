const path = require("path");
const logger = require("../utils/logger");

const translations = {};
let loaded = false;

function loadTranslations() {
  const i18nDir = path.resolve(__dirname, "..", "i18n");
  try {
    translations.en = require(path.join(i18nDir, "en.json"));
    translations.om = require(path.join(i18nDir, "om.json"));
    try {
      translations.am = require(path.join(i18nDir, "am.json"));
    } catch (_) {
      // Do not silently fall back to English: that hides missing translations.
      logger.error("i18n: am.json could not be loaded. Amharic will fall back to English.");
      translations.am = {};
    }
    warnMissingKeys(translations.en, translations.om, "Afaan Oromoo (om)");
    warnMissingKeys(translations.en, translations.am, "Amharic (am)");
    loaded = true;
    logger.info(`i18n loaded: English (${Object.keys(translations.en).length} sections), Afaan Oromoo (${Object.keys(translations.om).length} sections), Amharic (${Object.keys(translations.am).length} sections)`);
  } catch (err) {
    logger.error(`Failed to load i18n files: ${err.message}`);
    throw err;
  }
}

/** Recursively list keys present in `reference` but missing from `target`. */
function missingKeys(reference, target, path = "") {
  const missing = [];
  for (const [key, value] of Object.entries(reference)) {
    const full = path ? `${path}.${key}` : key;
    if (!(key in target)) {
      missing.push(full);
    } else if (
      typeof value === "object" &&
      value !== null &&
      !Array.isArray(value) &&
      typeof target[key] === "object"
    ) {
      missing.push(...missingKeys(value, target[key], full));
    }
  }
  return missing;
}

function warnMissingKeys(reference, target, locale) {
  if (!target || Object.keys(target).length === 0) return;
  const missing = missingKeys(reference, target);
  if (missing.length) {
    logger.warn(
      `i18n: ${locale} is missing ${missing.length} keys present in English: ${missing
        .slice(0, 8)
        .join(", ")}${missing.length > 8 ? " ..." : ""}`
    );
  }
}

function t(key, lang = "en", params = {}) {
  if (!loaded) loadTranslations();

  const locale = translations[lang] || translations.en;
  const keys = key.split(".");
  let value = locale;

  for (const k of keys) {
    if (value && typeof value === "object" && k in value) {
      value = value[k];
    } else {
      value = translations.en;
      for (const k2 of keys) {
        if (value && typeof value === "object" && k2 in value) {
          value = value[k2];
        } else {
          return key;
        }
      }
      break;
    }
  }

  if (typeof value !== "string") return key;

  return value.replace(/\{\{(\w+)\}\}/g, (_, name) => {
    return params[name] !== undefined ? String(params[name]) : `{{${name}}}`;
  });
}

/** Interface text. Values put into it must already be HTML-safe. */
function ui(key, lang, params = {}) {
  return t(`ui.${key}`, getLangCode(lang), params);
}

function getLangCode(lang) {
  if (!lang) return "en";
  const normalized = String(lang).toLowerCase();
  if (normalized === "oromo" || normalized === "om") return "om";
  if (normalized === "amharic" || normalized === "am") return "am";
  return "en";
}

/** Language name used across the bot: "english", "oromo" or "amharic". */
function normalizeLang(lang) {
  return { om: "oromo", am: "amharic" }[getLangCode(lang)] || "english";
}

function isTranslationLoaded() {
  return loaded;
}

module.exports = { loadTranslations, t, ui, getLangCode, normalizeLang, isTranslationLoaded };
