const crypto = require("crypto");
const logger = require("./logger");
const { BUSINESS_TYPES } = require("../config/companyDefaults");
const { getBannerUrl } = require("../services/bannerService");
const { escapeHTML, richText, stripHTML, isHttpUrl } = require("./helpers");
const { ui, getLangCode } = require("../services/i18nService");
const { getActiveServices, getServicesByCategory, getServiceById } = require("../services/serviceCatalogService");
const { getActiveProducts, getProductById } = require("../services/productCatalogService");
const { getActivePortfolio, getPortfolioById } = require("../services/portfolioService");
const { getFounders, getActiveTeam } = require("../services/teamService");
const { getPublishedAnnouncements, getAnnouncementById } = require("../services/announcementService");
const {
  getConfig,
  getWelcomeMessage,
  getSocialLinks,
  getChannelLinks,
  getMenuVisibility,
} = require("../services/businessConfigService");

/**
 * Customer screens. Each screen has a text function and a keyboard function.
 * All text is Telegram HTML; stored values are escaped before they are used.
 */

const TELEGRAM_TEXT_LIMIT = 4096;
const ANNOUNCEMENTS_PER_PAGE = 8;

const CORE_CATEGORIES = {
  software: "Software Development",
  ecommerce: "E-commerce Solutions",
  automation: "Business Automation",
  innovation: "Digital Innovation",
};

/** style: "primary" (blue), "success" (green) or "danger" (red). Older Telegram apps ignore it. */
const button = (text, callback_data, style) => (style ? { text, callback_data, style } : { text, callback_data });
const linkButton = (text, url) => ({ text, url });
const mainMenuButton = (lang) => button(ui("nav.main_menu", lang), "main_menu");
const heading = (text) => `<b>${escapeHTML(text)}</b>`;
/** Text in a block with a coloured edge. The content must already be HTML-safe. */
const card = (html) => `<blockquote>${html}</blockquote>`;
const bullets = (items) => items.map((item) => `• ${escapeHTML(item)}`).join("\n");
const requestButton = (lang, action = "start_quote", label = "nav.request_service") => button(ui(label, lang), action, "primary");
const isVisible = (section) => getMenuVisibility()[section] !== false;

const canSendRequests = () => isVisible("support") || isVisible("request_service");

/** Put buttons in rows of two. */
function inPairs(buttons) {
  const rows = [];
  for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));
  return rows;
}

/** A company text in the user's language. English is stored without a suffix. */
function companyText(field, lang) {
  const company = getConfig().company;
  const suffix = { om: "Or", am: "Am" }[getLangCode(lang)] || "";
  return company[`${field}${suffix}`] || company[field] || "";
}

// ----------------------------------------------------
// Home and language
// ----------------------------------------------------
function getWelcomeText(lang = "english", firstName = "") {
  // Welcome messages may contain {{name}}; older ones used "Valued Client".
  const text = getWelcomeMessage(lang).replace(/\{\{name\}\}|Valued Client/g, () => firstName);
  return richText(text);
}

function getMainMenuKeyboard(lang = "english", isStaffUser = false) {
  const sections = [
    ["services", "nav.services", "view_services"],
    ["portfolio", "nav.projects", "view_portfolio"],
    ["about", "nav.about", "view_about"],
    ["team", "nav.team", "view_team"],
    ["support", "nav.support", "view_support"],
    ["contact", "nav.contact", "view_contact"],
    ["announcements", "nav.announcements", "view_announcements"],
    [canSendRequests() ? null : "hidden", "nav.my_requests", "view_requests"],
    [null, "nav.home", "main_menu"],
  ];
  const buttons = sections
    .filter(([section]) => section === null || (section !== "hidden" && isVisible(section)))
    .map(([, label, action]) => button(ui(label, lang), action));
  // Short codes in every language, so nobody is stuck in a language they cannot read.
  if (isVisible("languages")) buttons.push(button("EN / OM / አማ", "switch_lang"));

  const rows = inPairs(buttons);
  if (isVisible("request_service")) rows.unshift([requestButton(lang)]);
  if (isStaffUser) rows.push([button("Admin Panel", "admin_nav_main")]);
  return { inline_keyboard: rows };
}

function getLanguagePromptText(_lang = "english", withIntro = false) {
  const inAllLanguages = (key) => ["english", "oromo", "amharic"].map((l) => ui(key, l)).join("\n");
  if (!withIntro) return inAllLanguages("language.prompt");
  return `${heading(getConfig().company.name)}\n\n${inAllLanguages("language.intro")}\n\n${inAllLanguages("language.prompt")}`;
}

function getLanguagesKeyboard(lang = "english", withMainMenu = true) {
  const rows = [
    [button("English", "lang_switch_english"), button("Afaan Oromoo", "lang_switch_oromo")],
    [button("አማርኛ", "lang_switch_amharic")],
  ];
  if (withMainMenu) rows.push([mainMenuButton(lang)]);
  return { inline_keyboard: rows };
}

// ----------------------------------------------------
// About and team
// ----------------------------------------------------
function getLeadershipText(lang) {
  const founders = getFounders()
    .map((founder) => card(`<b>${escapeHTML(founder.name)}</b>\n${escapeHTML(founder.role)}`))
    .join("\n");
  return `${heading(ui("about.leadership", lang))}\n${founders}\n${ui("about.leadership_note", lang)}`;
}

function getAboutText(lang = "english") {
  const company = getConfig().company;
  const parts = [`${heading(ui("about.title", lang, { company: company.name }))}`];
  if (company.brandMessage) parts.push(`<i>${escapeHTML(company.brandMessage)}</i>`);

  for (const [label, field] of [["background", "about"], ["vision", "vision"], ["mission", "mission"]]) {
    const text = companyText(field, lang);
    if (text) parts.push(`${heading(ui(`about.${label}`, lang))}\n${card(richText(text))}`);
  }

  const values = companyText("values", lang).split("\n").map((value) => value.trim()).filter(Boolean);
  if (values.length) {
    parts.push(`${heading(ui("about.values", lang))}\n${card(bullets(values))}`);
  }
  parts.push(getLeadershipText(lang));
  return parts.join("\n\n");
}

function getAboutKeyboard(lang = "english") {
  return {
    inline_keyboard: [
      [button(ui("nav.team", lang), "view_team"), button(ui("nav.services", lang), "view_services")],
      [button(ui("nav.contact", lang), "view_contact"), mainMenuButton(lang)],
    ],
  };
}

function getTeamText(lang = "english") {
  let text = `${heading(ui("team.title", lang))}\n\n${getLeadershipText(lang)}`;
  const members = getActiveTeam();
  if (members.length) {
    const list = members.map((member) => {
      const bio = member.bio ? `\n${escapeHTML(member.bio)}` : "";
      return card(`<b>${escapeHTML(member.name)}</b>\n${escapeHTML(member.role)}${bio}`);
    });
    text += `\n\n${heading(ui("team.members", lang))}\n${list.join("\n")}`;
  }
  return text;
}

function getTeamKeyboard(lang = "english") {
  return {
    inline_keyboard: [
      [button(ui("nav.about", lang), "view_about"), button(ui("nav.contact", lang), "view_contact")],
      [mainMenuButton(lang)],
    ],
  };
}

// ----------------------------------------------------
// Services
// ----------------------------------------------------
/** Callback for a category. Categories added by administrators use a short hash. */
function categoryAction(category) {
  const core = Object.keys(CORE_CATEGORIES).find((key) => CORE_CATEGORIES[key] === category);
  if (core) return `srv_cat_${core}`;
  return `srv_cat_h${crypto.createHash("sha256").update(category).digest("hex").slice(0, 10)}`;
}

function getActiveCategories() {
  const present = [...new Set(getActiveServices().map((service) => service.category).filter(Boolean))];
  const core = Object.values(CORE_CATEGORIES).filter((category) => present.includes(category));
  return [...core, ...present.filter((category) => !core.includes(category))];
}

function resolveCategory(action) {
  return getActiveCategories().find((category) => categoryAction(category) === action) || null;
}

function categoryLabel(category, lang) {
  const core = Object.keys(CORE_CATEGORIES).find((key) => CORE_CATEGORIES[key] === category);
  return core ? ui(`category.${core}`, lang) : category;
}

function formatPrice(service, lang) {
  if (!service.startingPrice) return ui("label.price_on_request", lang);
  return `${Number(service.startingPrice).toLocaleString("en-US")} ${service.currency || "USD"}`;
}

function getServicesText(lang = "english", selectedCategory = null) {
  if (selectedCategory) {
    const lines = getServicesByCategory(selectedCategory)
      .map((service) => `<b>${escapeHTML(service.name)}</b>\n${card(escapeHTML(service.description))}`);
    const body = lines.length ? `${lines.join("\n")}\n\n${ui("services.category_intro", lang)}` : ui("services.empty", lang);
    return `${heading(categoryLabel(selectedCategory, lang))}\n\n${body}`;
  }

  const categories = getActiveCategories();
  if (!categories.length) return `${heading(ui("services.title", lang))}\n\n${ui("services.empty", lang)}`;
  const overview = categories.map((category) => {
    const names = getServicesByCategory(category).map((service) => service.name);
    return `<b>${escapeHTML(categoryLabel(category, lang))}</b>\n${card(bullets(names))}`;
  });
  return `${heading(ui("services.title", lang))}\n\n${ui("services.intro", lang)}\n\n${overview.join("\n")}`;
}

function getServicesKeyboard(lang = "english", selectedCategory = null) {
  const rows = [];
  if (selectedCategory) {
    for (const service of getServicesByCategory(selectedCategory)) {
      rows.push([button(service.name, `srv_view_${service.id}`)]);
    }
    rows.push([button(ui("services.all", lang), "view_services"), mainMenuButton(lang)]);
    return { inline_keyboard: rows };
  }

  rows.push(...inPairs(getActiveCategories().map((c) => button(categoryLabel(c, lang), categoryAction(c)))));
  if (getBusinessTypes().length) rows.push([button(ui("nav.solutions", lang), "view_solutions")]);
  if (isVisible("products") && getActiveProducts().length) rows.push([button(ui("nav.products", lang), "view_products")]);
  if (isVisible("request_service")) rows.push([requestButton(lang)]);
  rows.push([mainMenuButton(lang)]);
  return { inline_keyboard: rows };
}

function featureList(features, lang) {
  if (!features || !features.length) return "";
  return `\n\n${heading(ui("label.features", lang))}\n${card(bullets(features))}`;
}

function getServiceDetail(serviceId, lang = "english") {
  const service = getServiceById(serviceId);
  if (!service || service.isActive === false) return null;

  let text = `${heading(service.name)}\n<i>${escapeHTML(categoryLabel(service.category, lang))}</i>\n\n${escapeHTML(service.description)}`;
  text += featureList(service.features, lang);
  text += `\n\n${heading(ui("label.price", lang))}: ${escapeHTML(formatPrice(service, lang))}`;
  if (service.estimatedDays) {
    text += `\n${heading(ui("label.timeline", lang))}: ${ui("label.days", lang, { count: service.estimatedDays })}`;
  }

  const rows = [];
  if (isVisible("request_service")) rows.push([requestButton(lang, `quote_service_${service.id}`, "services.request_this")]);
  rows.push([button(ui("nav.back", lang), categoryAction(service.category)), mainMenuButton(lang)]);
  return { text, keyboard: { inline_keyboard: rows } };
}

// ----------------------------------------------------
// Solutions by business type
// ----------------------------------------------------
const servicesForBusiness = (type) =>
  (BUSINESS_TYPES[type] || []).map(getServiceById).filter((service) => service && service.isActive !== false);
const getBusinessTypes = () => Object.keys(BUSINESS_TYPES).filter((type) => servicesForBusiness(type).length);

function getSolutionsText(lang = "english") {
  return `${heading(ui("solutions.title", lang))}\n\n${ui("solutions.intro", lang)}`;
}

function getSolutionsKeyboard(lang = "english") {
  return {
    inline_keyboard: [
      ...getBusinessTypes().map((type) => [button(ui(`business.${type}`, lang), `sol_view_${type}`)]),
      [button(ui("nav.services", lang), "view_services"), mainMenuButton(lang)],
    ],
  };
}

function getSolutionDetail(type, lang = "english") {
  if (!Object.hasOwn(BUSINESS_TYPES, type)) return null;
  const services = servicesForBusiness(type);
  if (!services.length) return null;
  const list = services.map((service) => `<b>${escapeHTML(service.name)}</b>\n${card(escapeHTML(service.description))}`);
  const rows = services.map((service) => [button(service.name, `srv_view_${service.id}`)]);
  if (isVisible("request_service")) rows.push([requestButton(lang, `quote_business_${type}`)]);
  rows.push([button(ui("solutions.other_types", lang), "view_solutions"), mainMenuButton(lang)]);
  return {
    text: `${heading(ui(`business.${type}`, lang))}\n\n${ui("solutions.suggested", lang)}\n\n${list.join("\n")}`,
    keyboard: { inline_keyboard: rows },
  };
}

// ----------------------------------------------------
// Products
// ----------------------------------------------------
function getProductsText(lang = "english") {
  const products = getActiveProducts();
  if (!products.length) return `${heading(ui("products.title", lang))}\n\n${ui("products.empty", lang)}`;
  const list = products.map((product) => `<b>${escapeHTML(product.name)}</b>\n${card(escapeHTML(product.description))}`);
  return `${heading(ui("products.title", lang))}\n\n${ui("products.intro", lang)}\n\n${list.join("\n")}`;
}

function getProductsKeyboard(lang = "english") {
  const rows = getActiveProducts().map((product) => [button(product.name, `prod_view_${product.id}`)]);
  if (isVisible("request_service")) rows.push([requestButton(lang)]);
  rows.push([button(ui("nav.services", lang), "view_services"), mainMenuButton(lang)]);
  return { inline_keyboard: rows };
}

function getProductDetail(productId, lang = "english") {
  const product = getProductById(productId);
  if (!product || product.isActive === false) return null;

  let text = `${heading(product.name)}\n<i>${escapeHTML(product.category)}</i>\n\n${escapeHTML(product.description)}`;
  text += featureList(product.features, lang);
  text += `\n\n${heading(ui("label.pricing", lang))}: ${escapeHTML(product.pricing || ui("label.price_on_request", lang))}`;

  const rows = [];
  if (isHttpUrl(product.demoUrl)) rows.push([linkButton(ui("products.view", lang), product.demoUrl)]);
  if (isVisible("request_service")) rows.push([requestButton(lang, `quote_service_${product.id}`, "products.order")]);
  rows.push([button(ui("products.all", lang), "view_products"), mainMenuButton(lang)]);
  return { text, keyboard: { inline_keyboard: rows } };
}

// ----------------------------------------------------
// Projects
// ----------------------------------------------------
function getPortfolioText(lang = "english") {
  const projects = getActivePortfolio();
  if (!projects.length) return `${heading(ui("projects.title", lang))}\n\n${ui("projects.empty", lang)}`;
  const list = projects.map((project) => card(`<b>${escapeHTML(project.title)}</b>\n${escapeHTML(project.category)}`));
  return `${heading(ui("projects.title", lang))}\n\n${ui("projects.intro", lang)}\n\n${list.join("\n")}`;
}

function getPortfolioKeyboard(lang = "english") {
  const rows = getActivePortfolio().map((project) => [button(project.title, `port_view_${project.id}`)]);
  if (isVisible("request_service")) rows.push([requestButton(lang)]);
  rows.push([mainMenuButton(lang)]);
  return { inline_keyboard: rows };
}

function getProjectDetail(projectId, lang = "english") {
  const project = getPortfolioById(projectId);
  if (!project || project.isActive === false) return null;

  let text = `${heading(project.title)}\n<i>${escapeHTML(project.category)}</i>\n\n${escapeHTML(project.description)}`;
  if (project.techStack) text += `\n\n${heading(ui("label.technology", lang))}\n${card(escapeHTML(project.techStack))}`;

  const links = [];
  if (isHttpUrl(project.liveUrl)) links.push(linkButton(ui("projects.visit", lang), project.liveUrl));
  if (isHttpUrl(project.githubUrl)) links.push(linkButton(ui("projects.source", lang), project.githubUrl));
  const rows = links.length ? [links] : [];
  rows.push([button(ui("projects.all", lang), "view_portfolio"), mainMenuButton(lang)]);
  return { text, keyboard: { inline_keyboard: rows } };
}

// ----------------------------------------------------
// Contact and channels
// ----------------------------------------------------
/** "@name" or a t.me link as a full URL. Empty when it is neither. */
function telegramUrl(handle) {
  const match = String(handle || "").trim().match(/^(?:@|(?:https?:\/\/)?t\.me\/)?([A-Za-z][A-Za-z0-9_]{3,31})$/);
  return match ? `https://t.me/${match[1]}` : "";
}

function getContactText(lang = "english") {
  const company = getConfig().company;
  const lines = [
    ["phone", company.phone],
    ["email", company.email],
    ["telegram", company.telegramContact],
    ["channel", company.telegram],
    ["website", company.website],
    ["location", company.location],
    ["hours", company.operatingHours],
  ]
    .filter(([, value]) => value)
    .map(([label, value]) => `<b>${ui(`contact.${label}`, lang)}:</b> ${escapeHTML(value)}`);
  return `${heading(ui("contact.title", lang))}\n\n${ui("contact.intro", lang)}\n\n${card(lines.join("\n"))}`;
}

function getContactKeyboard(lang = "english") {
  const company = getConfig().company;
  const links = [];
  const chatUrl = telegramUrl(company.telegramContact);
  if (chatUrl) links.push(linkButton(ui("contact.message", lang), chatUrl));
  if (isHttpUrl(company.website)) links.push(linkButton(ui("contact.website", lang), company.website));

  const rows = links.length ? [links] : [];
  const actions = [];
  if (isVisible("support")) actions.push(button(ui("nav.support", lang), "view_support"));
  if (isVisible("request_service")) actions.push(requestButton(lang));
  if (actions.length) rows.push(actions);
  const last = isVisible("channels") ? [button(ui("nav.channels", lang), "view_channels")] : [];
  rows.push([...last, mainMenuButton(lang)]);
  return { inline_keyboard: rows };
}

function getChannelsText(lang = "english") {
  return `${heading(ui("channels.title", lang))}\n\n${ui("channels.intro", lang)}`;
}

function getChannelsKeyboard(lang = "english") {
  const toButton = (link) => linkButton(link.icon ? `${link.icon} ${link.name}` : link.name, link.url);
  const rows = getChannelLinks().filter((link) => isHttpUrl(link.url)).map((link) => [toButton(link)]);
  rows.push(...inPairs(getSocialLinks().filter((link) => isHttpUrl(link.url)).map(toButton)));
  rows.push([mainMenuButton(lang)]);
  return { inline_keyboard: rows };
}

// ----------------------------------------------------
// Announcements
// ----------------------------------------------------
function announcementDate(item) {
  return item.publishedAt ? String(item.publishedAt).slice(0, 10) : "";
}

function getAnnouncementsText(lang = "english") {
  const body = getPublishedAnnouncements().length ? ui("ann.intro", lang) : ui("ann.empty", lang);
  return `${heading(ui("ann.title", lang))}\n\n${body}`;
}

function getAnnouncementsKeyboard(lang = "english", page = 0) {
  const items = getPublishedAnnouncements();
  const lastPage = Math.max(0, Math.ceil(items.length / ANNOUNCEMENTS_PER_PAGE) - 1);
  const current = Math.min(Math.max(0, page), lastPage);
  const start = current * ANNOUNCEMENTS_PER_PAGE;

  const rows = items.slice(start, start + ANNOUNCEMENTS_PER_PAGE).map((item) => {
    const type = ui(`ann.type_${item.type}`, lang);
    return [button(`${type}: ${item.title}`, `ann_view_${item.id}`)];
  });
  const paging = [];
  if (current > 0) paging.push(button(ui("nav.previous", lang), `ann_page_${current - 1}`));
  if (current < lastPage) paging.push(button(ui("nav.next", lang), `ann_page_${current + 1}`));
  if (paging.length) rows.push(paging);

  const channelUrl = telegramUrl(getConfig().company.telegram);
  if (channelUrl) rows.push([linkButton(ui("contact.channel", lang), channelUrl)]);
  rows.push([mainMenuButton(lang)]);
  return { inline_keyboard: rows };
}

function formatAnnouncement(item, lang) {
  const meta = [ui(`ann.type_${item.type}`, lang), announcementDate(item)].filter(Boolean).join(" | ");
  return `${heading(item.title)}\n<i>${meta}</i>\n\n${richText(item.body)}`;
}

function getAnnouncementDetail(announcementId, lang = "english") {
  const item = getAnnouncementById(announcementId);
  if (!item || !item.isActive) return null;
  const rows = [];
  if (isHttpUrl(item.link)) rows.push([linkButton(ui("ann.open_link", lang), item.link)]);
  rows.push([button(ui("ann.all", lang), "view_announcements"), mainMenuButton(lang)]);
  return { text: formatAnnouncement(item, lang), keyboard: { inline_keyboard: rows } };
}

// ----------------------------------------------------
// Customer support
// ----------------------------------------------------
function getSupportText(lang = "english") {
  return `${heading(ui("support.title", lang))}\n\n${ui("support.intro", lang)}`;
}

function getSupportKeyboard(lang = "english") {
  const rows = [
    [button(ui("support.ask", lang), "support_question"), button(ui("support.feedback", lang), "support_feedback")],
  ];
  if (isVisible("request_service")) rows.push([requestButton(lang)]);
  const tools = [button(ui("nav.my_requests", lang), "view_requests")];
  if (isVisible("verify_media")) tools.push(button(ui("nav.verify_media", lang), "verify_media_prompt"));
  rows.push(tools);
  rows.push([button(ui("nav.contact", lang), "view_contact"), mainMenuButton(lang)]);
  return { inline_keyboard: rows };
}

// ----------------------------------------------------
// Sending
// ----------------------------------------------------
function fitToLimit(text) {
  // Telegram counts the characters people see, not the HTML tags.
  if (stripHTML(text).length <= TELEGRAM_TEXT_LIMIT) return { text, parseMode: "HTML" };
  // Cutting HTML could leave a tag open, so an overlong message goes out plain.
  return { text: `${stripHTML(text).slice(0, TELEGRAM_TEXT_LIMIT - 3)}...`, parseMode: undefined };
}

/**
 * Edit the message when there is one, otherwise send a new one. If Telegram
 * rejects the formatting, the same content is delivered as plain text.
 * banner is a web address from getBannerUrl, or empty.
 */
async function safeEditOrSend(bot, chatId, messageId, html, replyMarkup, banner = "") {
  const { text, parseMode } = fitToLimit(html);
  // The library sends nested values as they are, so this one must be JSON text.
  const preview = banner
    ? { link_preview_options: JSON.stringify({ url: banner, prefer_large_media: true, show_above_text: true }) }
    : { disable_web_page_preview: true };
  const base = { reply_markup: replyMarkup, ...preview };
  const formatted = parseMode ? { ...base, parse_mode: parseMode } : base;
  const attempts = [];
  if (messageId) attempts.push((options, body) => bot.editMessageText(body, { ...options, chat_id: chatId, message_id: messageId }));
  attempts.push((options, body) => bot.sendMessage(chatId, body, options));

  for (const attempt of attempts) {
    try {
      await attempt(formatted, text);
      return true;
    } catch (err) {
      const reason = String(err.message);
      if (reason.includes("message is not modified")) return true;
      if (!reason.includes("can't parse entities")) {
        logger.debug(`Message delivery attempt failed: ${reason}`);
        continue;
      }
    }
    try {
      await attempt(base, stripHTML(text));
      return true;
    } catch (err) {
      logger.debug(`Plain text delivery failed: ${err.message}`);
    }
  }
  logger.error(`Could not deliver a message to chat ${chatId}.`);
  return false;
}

/** Send a new message with the same fallbacks. */
function sendScreen(bot, chatId, html, replyMarkup) {
  return safeEditOrSend(bot, chatId, null, html, replyMarkup);
}

module.exports = {
  CORE_CATEGORIES,
  button,
  linkButton,
  mainMenuButton,
  inPairs,
  heading,
  card,
  getBusinessTypes,
  getSolutionsText,
  getSolutionsKeyboard,
  getSolutionDetail,
  telegramUrl,
  getWelcomeText,
  getMainMenuKeyboard,
  getLanguagePromptText,
  getLanguagesKeyboard,
  getAboutText,
  getAboutKeyboard,
  getTeamText,
  getTeamKeyboard,
  resolveCategory,
  categoryLabel,
  getServicesText,
  getServicesKeyboard,
  getServiceDetail,
  getProductsText,
  getProductsKeyboard,
  getProductDetail,
  getPortfolioText,
  getPortfolioKeyboard,
  getProjectDetail,
  getContactText,
  getContactKeyboard,
  getChannelsText,
  getChannelsKeyboard,
  getAnnouncementsText,
  getAnnouncementsKeyboard,
  getAnnouncementDetail,
  formatAnnouncement,
  getSupportText,
  getSupportKeyboard,
  safeEditOrSend,
  sendScreen,
  getBannerUrl,
};
