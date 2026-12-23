const views = require("../utils/uiComponents");
const { ui } = require("../services/i18nService");
const { getRequestsText, getRequestsKeyboard } = require("./requestScreens");
const { isStaff } = require("../services/rbacService");

/**
 * Every customer screen by name. Commands, buttons, typed questions and deep
 * links all open screens through here, so they always show the same content.
 */
const SCREENS = {
  home: {
    text: (lang, ctx) => views.getWelcomeText(lang, ctx.firstName),
    keyboard: (lang, ctx) => views.getMainMenuKeyboard(lang, isStaff(ctx.userId)),
  },
  about: { text: views.getAboutText, keyboard: views.getAboutKeyboard },
  services: { text: (lang) => views.getServicesText(lang), keyboard: (lang) => views.getServicesKeyboard(lang) },
  solutions: { text: views.getSolutionsText, keyboard: views.getSolutionsKeyboard },
  requests: { text: getRequestsText, keyboard: getRequestsKeyboard, isPersonal: true },
  products: { text: views.getProductsText, keyboard: views.getProductsKeyboard },
  projects: { text: views.getPortfolioText, keyboard: views.getPortfolioKeyboard },
  team: { text: views.getTeamText, keyboard: views.getTeamKeyboard },
  contact: { text: views.getContactText, keyboard: views.getContactKeyboard },
  channels: { text: views.getChannelsText, keyboard: views.getChannelsKeyboard },
  support: { text: views.getSupportText, keyboard: views.getSupportKeyboard },
  announcements: { text: views.getAnnouncementsText, keyboard: (lang) => views.getAnnouncementsKeyboard(lang) },
  language: { text: (lang) => views.getLanguagePromptText(lang), keyboard: (lang) => views.getLanguagesKeyboard(lang) },
  help: {
    text: (lang) => ui("help.text", lang),
    keyboard: (lang) => ({
      inline_keyboard: [
        [views.button(ui("nav.support", lang), "view_support"), views.button(ui("nav.contact", lang), "view_contact")],
        [views.button(ui("help.stats", lang), "help_stats"), views.button(ui("help.forget", lang), "help_forget")],
        [views.mainMenuButton(lang)],
      ],
    }),
  },
};

/** ctx: { bot, chatId, messageId, userId, firstName, lang }. messageId is set when editing. */
async function openScreen(name, ctx) {
  const screen = SCREENS[name];
  if (!screen) return false;
  if (screen.isPersonal && ctx.isPrivate === false) {
    await views.sendScreen(ctx.bot, ctx.chatId, ui("form.private_only", ctx.lang));
    return true;
  }
  await views.safeEditOrSend(
    ctx.bot,
    ctx.chatId,
    ctx.messageId || null,
    screen.text(ctx.lang, ctx),
    screen.keyboard(ctx.lang, ctx),
    views.getBannerUrl(name, ctx.lang)
  );
  return true;
}

module.exports = { SCREENS, openScreen };
