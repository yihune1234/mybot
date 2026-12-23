const logger = require("../utils/logger");
const { formatDate, escapeHTML } = require("../utils/helpers");
const { getWeather, formatWeather } = require("../services/weatherService");
const { setReminder } = require("../services/reminderService");
const { getUserStats, hasSelectedLanguage } = require("../services/userService");
const { clearMemory, clearUserState, getUserState } = require("../services/memoryService");
const { t, ui, getLangCode } = require("../services/i18nService");
const { trackBotReply } = require("../services/eventTracker");
const { REMINDER_MAX_MS, STATE_IDLE } = require("../utils/constants");
const { button, mainMenuButton, sendScreen, getLanguagePromptText, getLanguagesKeyboard } = require("../utils/uiComponents");
const { openScreen, SCREENS } = require("./screens");
const { startQuote, cancelForm } = require("./customerFormHandler");

/** Commands that open a screen. Several names can lead to the same screen. */
const SCREEN_COMMANDS = {
  menu: "home",
  home: "home",
  about: "about",
  services: "services",
  products: "products",
  projects: "projects",
  portfolio: "projects",
  team: "team",
  contact: "contact",
  channels: "channels",
  support: "support",
  announcements: "announcements",
  solutions: "solutions",
  requests: "requests",
  language: "language",
  help: "help",
};

const REMINDER_UNITS = { s: 1000, m: 60000, h: 3600000 };

function getStatsText(stats, lang) {
  if (!stats) return ui("cmd.stats_empty", lang);
  const names = { english: "English", oromo: "Afaan Oromoo", amharic: "አማርኛ" };
  return ui("cmd.stats", lang, {
    first: formatDate(stats.firstSeen),
    count: stats.messageCount,
    language: names[stats.preferredLanguage] || names[lang] || "English",
  });
}

async function handleStart(args, ctx) {
  if (!hasSelectedLanguage(ctx.userId)) {
    await sendScreen(ctx.bot, ctx.chatId, getLanguagePromptText(ctx.lang, true), getLanguagesKeyboard(ctx.lang, false));
    return;
  }
  // A link such as t.me/<bot>?start=services opens that screen directly.
  const target = args.toLowerCase();
  if (target === "quote") await startQuote(ctx);
  else await openScreen(Object.hasOwn(SCREENS, target) ? target : "home", ctx);
}

async function handleReminder(args, ctx) {
  const reply = (key, params) => sendScreen(ctx.bot, ctx.chatId, ui(key, ctx.lang, params));
  const match = args.match(/^(\S+)\s+([\s\S]+)$/);
  if (!match) {
    await ctx.bot.sendMessage(ctx.chatId, ui("cmd.remind_usage", ctx.lang));
    return;
  }
  const time = match[1].match(/^(\d{1,6})(s|sec|seconds?|m|min|minutes?|h|hr|hours?)$/i);
  const delay = time ? parseInt(time[1], 10) * REMINDER_UNITS[time[2][0].toLowerCase()] : 0;
  if (!delay) return void (await reply("cmd.remind_invalid"));
  if (delay > REMINDER_MAX_MS) return void (await reply("cmd.remind_max"));
  setReminder(ctx.userId, ctx.chatId, delay, match[2].trim().slice(0, 500), ctx.bot, ctx.lang);
  await reply("cmd.remind_set", { time: escapeHTML(match[1]) });
}

async function handleWeather(city, ctx) {
  if (!city) return sendScreen(ctx.bot, ctx.chatId, ui("cmd.weather_usage", ctx.lang));
  const weather = await getWeather(city.slice(0, 80));
  return sendScreen(ctx.bot, ctx.chatId, weather ? formatWeather(weather) : ui("cmd.weather_failed", ctx.lang));
}

async function handlePing(ctx) {
  const label = t("commands.ping_response", getLangCode(ctx.lang));
  const start = Date.now();
  const sent = await ctx.bot.sendMessage(ctx.chatId, label);
  const text = `${label}\n${t("commands.ping_time", getLangCode(ctx.lang))}: ${Date.now() - start} ms`;
  await ctx.bot.editMessageText(text, { chat_id: ctx.chatId, message_id: sent.message_id });
}

/** Runs a customer command. Returns false when the command does not exist. */
async function handleCommand(command, args, ctx) {
  const { bot, chatId, userId, lang } = ctx;

  if (command === "cancel") {
    if (getUserState(userId).state === STATE_IDLE) {
      await sendScreen(bot, chatId, ui("form.nothing_to_cancel", lang), { inline_keyboard: [[mainMenuButton(lang)]] });
    } else {
      await cancelForm(ctx);
    }
    return true;
  }

  const actions = {
    start: () => handleStart(args, ctx),
    quote: () => startQuote(ctx),
    ping: () => handlePing(ctx),
    remind: () => handleReminder(args, ctx),
    weather: () => handleWeather(args, ctx),
    stats: () => sendScreen(bot, chatId, getStatsText(getUserStats(userId), lang), { inline_keyboard: [[mainMenuButton(lang)]] }),
    privacy: () => sendScreen(bot, chatId, ui("cmd.privacy", lang), { inline_keyboard: [[mainMenuButton(lang)]] }),
    forget: () => {
      clearMemory(userId);
      return sendScreen(bot, chatId, ui("cmd.forget_done", lang), { inline_keyboard: [[mainMenuButton(lang)]] });
    },
    clearhistory: () => {
      clearMemory(userId);
      return sendScreen(bot, chatId, ui("cmd.forget_done", lang), { inline_keyboard: [[mainMenuButton(lang)]] });
    },
  };
  const isScreen = Object.hasOwn(SCREEN_COMMANDS, command);
  if (!isScreen && !Object.hasOwn(actions, command)) return false;
  const action = isScreen ? () => openScreen(SCREEN_COMMANDS[command], ctx) : actions[command];

  // A command always leaves the form that was open.
  clearUserState(userId);
  await action();
  trackBotReply(userId, ctx.firstName, `/${command}`, `Opened /${command}`);
  logger.info(`User ${userId} used /${command}`);
  return true;
}

function unknownCommand(ctx) {
  return sendScreen(ctx.bot, ctx.chatId, ui("general.unknown_command", ctx.lang), {
    inline_keyboard: [[button(ui("nav.help", ctx.lang), "view_help"), mainMenuButton(ctx.lang)]],
  });
}

module.exports = { handleCommand, unknownCommand, getStatsText };
