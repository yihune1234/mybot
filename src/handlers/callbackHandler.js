const logger = require("../utils/logger");
const { getUserStats, getUserLanguage, setUserLanguage } = require("../services/userService");
const { clearMemory, clearUserState } = require("../services/memoryService");
const { ui, normalizeLang } = require("../services/i18nService");
const { trackLanguageSelection } = require("../services/eventTracker");
const views = require("../utils/uiComponents");
const { openScreen } = require("./screens");
const { getRequestDetail } = require("./requestScreens");
const { isFormCallback, handleFormCallback } = require("./customerFormHandler");
const { promptForMedia } = require("./mediaHandler");
const { getStatsText } = require("./commandHandler");

const SCREEN_ACTIONS = {
  main_menu: "home",
  view_about: "about",
  view_services: "services",
  view_solutions: "solutions",
  view_requests: "requests",
  view_products: "products",
  view_portfolio: "projects",
  view_team: "team",
  view_contact: "contact",
  view_channels: "channels",
  view_support: "support",
  view_announcements: "announcements",
  view_help: "help",
  switch_lang: "language",
};

const LANGUAGE_ACTIONS = {
  // The short forms are on messages that earlier versions already sent.
  lang_en: "english",
  lang_om: "oromo",
  lang_am: "amharic",
  lang_switch_english: "english",
  lang_switch_oromo: "oromo",
  lang_switch_amharic: "amharic",
};

/** Detail screens: button prefix, function that builds the screen, list to return to. */
const DETAIL_ACTIONS = [
  ["sol_view_", views.getSolutionDetail, "solutions", "services.not_found"],
  ["srv_view_", views.getServiceDetail, "services", "services.not_found"],
  ["prod_view_", views.getProductDetail, "products", "products.not_found"],
  ["port_view_", views.getProjectDetail, "projects", "projects.not_found"],
  ["ann_view_", views.getAnnouncementDetail, "announcements", "ann.not_found"],
];

/** Telegram rejects answers to old button presses. That must not stop the action. */
async function answer(bot, id, options) {
  try {
    await bot.answerCallbackQuery(id, options);
  } catch (err) {
    logger.debug(`Could not answer callback query: ${err.message}`);
  }
}

async function handleCallback(callbackQuery, bot) {
  if (!callbackQuery || !callbackQuery.from) {
    logger.error("Received a callback query without a sender.");
    return;
  }

  const userId = callbackQuery.from.id;
  const lang = normalizeLang(getUserLanguage(userId) || callbackQuery.from.language_code);
  const msg = callbackQuery.message;
  if (!msg) {
    await answer(bot, callbackQuery.id, { text: ui("general.error", lang) });
    return;
  }

  const data = callbackQuery.data || "";
  const ctx = {
    bot,
    chatId: msg.chat.id,
    messageId: msg.message_id,
    userId,
    firstName: callbackQuery.from.first_name || "",
    username: callbackQuery.from.username || "",
    lang,
  };
  const isPrivate = !msg.chat.type || msg.chat.type === "private";

  if (data.startsWith("admin_")) {
    const { handleAdminCallback } = require("./businessAdminHandler");
    await handleAdminCallback(data, callbackQuery, bot);
    return;
  }

  const needsPrivateChat = isFormCallback(data) || data === "verify_media_prompt" || data === "view_requests" || data.startsWith("req_");
  if (needsPrivateChat && !isPrivate) {
    await answer(bot, callbackQuery.id, { text: ui("form.private_only", lang), show_alert: true });
    return;
  }
  await answer(bot, callbackQuery.id);

  if (isFormCallback(data)) {
    await handleFormCallback(data, ctx);
    return;
  }

  // Leaving a form through any other button ends it, so the next message
  // the user types is not taken as an answer.
  clearUserState(userId);

  if (LANGUAGE_ACTIONS[data]) {
    ctx.lang = LANGUAGE_ACTIONS[data];
    setUserLanguage(userId, ctx.lang);
    trackLanguageSelection(userId, ctx.firstName, ctx.lang);
    await openScreen("home", ctx);
    return;
  }

  if (SCREEN_ACTIONS[data]) {
    await openScreen(SCREEN_ACTIONS[data], ctx);
    return;
  }

  if (data.startsWith("srv_cat_")) {
    const category = views.resolveCategory(data);
    if (!category) {
      await openScreen("services", ctx);
      return;
    }
    await views.safeEditOrSend(bot, ctx.chatId, ctx.messageId, views.getServicesText(lang, category), views.getServicesKeyboard(lang, category), views.getBannerUrl("services", lang));
    return;
  }

  if (data.startsWith("ann_page_")) {
    const page = parseInt(data.slice("ann_page_".length), 10) || 0;
    await views.safeEditOrSend(bot, ctx.chatId, ctx.messageId, views.getAnnouncementsText(lang), views.getAnnouncementsKeyboard(lang, page), views.getBannerUrl("announcements", lang));
    return;
  }

  for (const [prefix, buildDetail, listScreen, notFoundKey] of DETAIL_ACTIONS) {
    if (!data.startsWith(prefix)) continue;
    const detail = buildDetail(data.slice(prefix.length), lang);
    if (detail) {
      await views.safeEditOrSend(bot, ctx.chatId, ctx.messageId, detail.text, detail.keyboard, views.getBannerUrl(listScreen, lang));
    } else {
      const back = { inline_keyboard: [[views.button(ui("nav.back", lang), `view_${listScreen === "projects" ? "portfolio" : listScreen}`), views.mainMenuButton(lang)]] };
      await views.safeEditOrSend(bot, ctx.chatId, ctx.messageId, ui(notFoundKey, lang), back);
    }
    return;
  }

  const requestMatch = data.match(/^req_view_(lead|inq)_(.+)$/);
  if (requestMatch) {
    const detail = getRequestDetail(userId, requestMatch[1], requestMatch[2], lang);
    const back = { inline_keyboard: [[views.button(ui("nav.my_requests", lang), "view_requests"), views.mainMenuButton(lang)]] };
    await views.safeEditOrSend(bot, ctx.chatId, ctx.messageId, detail?.text || ui("requests.not_found", lang), detail?.keyboard || back);
    return;
  }

  if (data === "verify_media_prompt") {
    await promptForMedia(ctx);
    return;
  }

  if (data === "help_stats" || data === "help_forget") {
    if (data === "help_forget") clearMemory(userId);
    const text = data === "help_forget" ? ui("cmd.forget_done", lang) : getStatsText(getUserStats(userId), lang);
    const back = { inline_keyboard: [[views.button(ui("nav.help", lang), "view_help"), views.mainMenuButton(lang)]] };
    await views.safeEditOrSend(bot, ctx.chatId, ctx.messageId, text, back);
    return;
  }

  // A button from an earlier version that no longer exists.
  logger.info(`Unknown button "${data}" pressed by ${userId}.`);
  await openScreen("home", { ...ctx, messageId: null });
}

module.exports = { handleCallback };
