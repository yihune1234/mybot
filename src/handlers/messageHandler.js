const { extractCity, escapeHTML } = require("../utils/helpers");
const { pickLocalizedTriggerReply, matchTriggerReply } = require("../services/replyService");
const { parseIntent } = require("../services/nluService");
const { addMemory, getContext, getUserState, clearUserState, setLastIntent } = require("../services/memoryService");
const { getWeather, formatWeather } = require("../services/weatherService");
const { trackUser, isNewUser, getUserLanguage, hasSelectedLanguage } = require("../services/userService");
const { detectLanguage } = require("../services/languageService");
const { ui, normalizeLang } = require("../services/i18nService");
const { trackMessage, trackBotReply } = require("../services/eventTracker");
const { notifyAIHandledInquiry } = require("../services/adminNotifier");
const { isStaff } = require("../services/rbacService");
const { shouldAttemptAI, isAIEnhanced } = require("../services/aiModeService");
const { generateAIResponse, isHighValueInquiry } = require("../services/aiService");
const { handleCommand, unknownCommand } = require("./commandHandler");
const { handleAdminCommand } = require("./adminCommandHandler");
const { handleAdminInput, isAdminState } = require("./adminInputHandler");
const { handleFormMessage, startQuote, cancelForm } = require("./customerFormHandler");
const { getMediaFile, promptForMedia, checkMedia } = require("./mediaHandler");
const { openScreen } = require("./screens");
const {
  button,
  mainMenuButton,
  getMainMenuKeyboard,
  getLanguagePromptText,
  getLanguagesKeyboard,
  sendScreen,
} = require("../utils/uiComponents");
const {
  SENTIMENT_ENCOURAGE_THRESHOLD,
  STATE_VERIFY_MEDIA,
  RATE_LIMIT_WINDOW_MS,
  RATE_LIMIT_MAX_MESSAGES,
  INTENT_ABOUT,
  INTENT_SERVICES,
  INTENT_PRODUCTS,
  INTENT_PORTFOLIO,
  INTENT_CHANNELS,
  INTENT_TEAM,
  INTENT_QUOTE,
  INTENT_CONTACT,
  INTENT_SUPPORT,
  INTENT_REQUESTS,
  INTENT_ANNOUNCEMENTS,
  INTENT_GREETING,
  INTENT_HELP,
  INTENT_GOODBYE,
  INTENT_THANKS,
  INTENT_WEATHER,
  INTENT_TIME,
  INTENT_IDENTITY,
} = require("../utils/constants");

/** Topics that lead to a screen, with the label and button used to confirm them. */
const TOPICS = {
  [INTENT_ABOUT]: ["about", "nav.about", "view_about"],
  [INTENT_SERVICES]: ["services", "nav.services", "view_services"],
  [INTENT_PRODUCTS]: ["products", "nav.products", "view_products"],
  [INTENT_PORTFOLIO]: ["projects", "nav.projects", "view_portfolio"],
  [INTENT_CHANNELS]: ["channels", "nav.channels", "view_channels"],
  [INTENT_TEAM]: ["team", "nav.team", "view_team"],
  [INTENT_CONTACT]: ["contact", "nav.contact", "view_contact"],
  [INTENT_SUPPORT]: ["support", "nav.support", "view_support"],
  [INTENT_REQUESTS]: ["requests", "nav.my_requests", "view_requests"],
  [INTENT_ANNOUNCEMENTS]: ["announcements", "nav.announcements", "view_announcements"],
  [INTENT_QUOTE]: [null, "nav.request_service", "start_quote"],
};

const CANCEL_WORDS = ["cancel", "dhiisi", "haqi", "ሰርዝ"];

let botUsername = null;
const messageTimes = new Map();

/** Set at startup, so commands addressed to another bot in a group are ignored. */
function setBotUsername(username) {
  botUsername = username ? username.toLowerCase() : null;
}

/** "/services@AriitiTechBot now" becomes { command: "services", args: "now" }. */
function parseCommand(text) {
  const match = text.match(/^\/([a-z0-9_]+)(?:@([a-z0-9_]+))?(?:\s+([\s\S]*))?$/i);
  if (!match) return null;
  return { command: match[1].toLowerCase(), target: match[2]?.toLowerCase() || null, args: (match[3] || "").trim() };
}

/** Returns "ok", "warn" (first message over the limit) or "ignore". */
function checkRate(userId) {
  const now = Date.now();
  const recent = (messageTimes.get(userId) || []).filter((time) => now - time < RATE_LIMIT_WINDOW_MS);
  recent.push(now);
  messageTimes.set(userId, recent);
  if (messageTimes.size > 5000) {
    for (const [id, times] of messageTimes) if (now - times[times.length - 1] > RATE_LIMIT_WINDOW_MS) messageTimes.delete(id);
  }
  if (recent.length <= RATE_LIMIT_MAX_MESSAGES) return "ok";
  return recent.length === RATE_LIMIT_MAX_MESSAGES + 1 ? "warn" : "ignore";
}

function resolveLanguage(msg) {
  return normalizeLang(getUserLanguage(msg.from.id) || msg.from.language_code);
}

async function handleMessage(msg, bot) {
  if (!msg.from || msg.from.is_bot) return;

  const userId = msg.from.id;
  const text = (msg.text || msg.caption || "").trim();
  const media = getMediaFile(msg);
  const parsed = msg.text ? parseCommand(text) : null;
  const isPrivate = !msg.chat.type || msg.chat.type === "private";

  // In groups, answer only commands that are meant for this bot.
  if (!isPrivate && !parsed) return;
  if (parsed?.target && botUsername && parsed.target !== botUsername) return;

  const ctx = {
    bot,
    chatId: msg.chat.id,
    messageId: null,
    userId,
    firstName: msg.from.first_name || "",
    username: msg.from.username || "",
    lang: resolveLanguage(msg),
    isPrivate,
  };

  const rate = checkRate(userId);
  if (rate === "warn") await sendScreen(bot, ctx.chatId, ui("general.too_fast", ctx.lang));
  if (rate !== "ok") return;

  const isFirstMessage = isNewUser(userId);
  trackUser(msg);
  trackMessage(msg, ctx.lang, isFirstMessage);

  if (parsed) {
    await routeCommand(parsed, msg, ctx);
    return;
  }

  const { state } = getUserState(userId);

  if (CANCEL_WORDS.includes(text.toLowerCase()) && state) {
    await cancelForm(ctx);
    return;
  }

  if (isAdminState(state)) {
    // A person who lost their role in the middle of an edit must not finish it.
    if (isStaff(userId)) {
      await handleAdminInput(text, ctx);
      return;
    }
    clearUserState(userId);
  }

  if (media && (state === STATE_VERIFY_MEDIA || /^\/?verify\b/i.test(msg.caption || ""))) {
    await checkMedia(msg, ctx);
    return;
  }
  if (state === STATE_VERIFY_MEDIA) {
    await sendScreen(bot, ctx.chatId, ui("verify.send_media", ctx.lang), {
      inline_keyboard: [[button(ui("nav.cancel", ctx.lang), "form_cancel")]],
    });
    return;
  }
  if (await handleFormMessage(msg.text ? text : "", ctx)) return;

  if (!hasSelectedLanguage(userId)) {
    await sendScreen(bot, ctx.chatId, getLanguagePromptText(ctx.lang, true), getLanguagesKeyboard(ctx.lang, false));
    return;
  }

  if (!msg.text) {
    await sendScreen(bot, ctx.chatId, ui("general.media_unsupported", ctx.lang), {
      inline_keyboard: [[button(ui("nav.support", ctx.lang), "view_support"), mainMenuButton(ctx.lang)]],
    });
    return;
  }

  await answerFreeText(text, ctx);
}

async function routeCommand({ command, args }, msg, ctx) {
  if (await handleAdminCommand(command, args, ctx)) return;

  if (!ctx.isPrivate && ["quote", "verify", "requests"].includes(command)) {
    await sendScreen(ctx.bot, ctx.chatId, ui("form.private_only", ctx.lang));
    return;
  }
  if (command === "verify") {
    if (getMediaFile(msg.reply_to_message)) await checkMedia(msg.reply_to_message, ctx);
    else await promptForMedia(ctx);
    return;
  }
  if (await handleCommand(command, args, ctx)) return;
  await unknownCommand(ctx);
}

/** Replies to an ordinary message: a matching topic, then AI if enabled, then the menu. */
async function answerFreeText(text, ctx) {
  const { bot, chatId, userId, lang } = ctx;
  bot.sendChatAction(chatId, "typing").catch(() => {});

  const history = getContext(userId)?.recentMessages || [];
  addMemory(userId, "user", text);

  const reply = async (html, keyboard) => {
    await sendScreen(bot, chatId, html, keyboard);
    trackBotReply(userId, ctx.firstName, text, html);
  };

  const { intent, confidence, sentiment } = parseIntent(text);
  setLastIntent(userId, intent);

  // Someone reporting a problem needs the support team, not a sales screen.
  const reportsProblem =
    sentiment.comparative < SENTIMENT_ENCOURAGE_THRESHOLD ||
    (intent === INTENT_SUPPORT && sentiment.comparative < 0);
  if (reportsProblem) {
    return reply(ui("support.problem", lang), {
      inline_keyboard: [
        [button(ui("support.ask", lang), "support_question"), button(ui("nav.contact", lang), "view_contact")],
        [mainMenuButton(lang)],
      ],
    });
  }

  const tryAIAnswer = async () => {
    if (!shouldAttemptAI()) return false;
    const aiReply = await generateAIResponse(text, history, detectAnswerLanguage(text, lang));
    if (!aiReply) return false;
    addMemory(userId, "bot", aiReply);
    await reply(aiReplyToHTML(aiReply), {
      inline_keyboard: [
        [button(ui("nav.request_service", lang), "start_quote"), button(ui("support.ask", lang), "support_question")],
        [mainMenuButton(lang)],
      ],
    });
    if (isHighValueInquiry(text)) {
      notifyAIHandledInquiry(userId, ctx.firstName, ctx.username, text, aiReply).catch(() => {});
    }
    return true;
  };

  if (intent === INTENT_GREETING && confidence >= 0.4) return openScreen("home", ctx);

  if (confidence >= 0.7) {
    if (intent === INTENT_QUOTE) return startQuote(ctx);
    const direct = await directReply(intent, text, ctx);
    if (direct) return reply(direct.html, direct.keyboard);
    if (TOPICS[intent] && (!isAIEnhanced() || confidence >= 0.9)) {
      await openScreen(TOPICS[intent][0], ctx);
      trackBotReply(userId, ctx.firstName, text, `Opened ${intent}`);
      return;
    }
  }

  if (isAIEnhanced() && (await tryAIAnswer())) return;

  if (confidence >= 0.7 && TOPICS[intent]) {
    await openScreen(TOPICS[intent][0], ctx);
    trackBotReply(userId, ctx.firstName, text, `Opened ${intent}`);
    return;
  }

  const prepared = matchTriggerReply(text, lang);
  if (prepared) {
    return reply(escapeHTML(prepared), { inline_keyboard: [[mainMenuButton(lang)]] });
  }

  if (confidence >= 0.4 && TOPICS[intent]) {
    const [, label, action] = TOPICS[intent];
    const topic = ui(label, lang);
    return reply(ui("general.did_you_mean", lang, { topic }), {
      inline_keyboard: [
        [button(ui("general.open_topic", lang, { topic }), action)],
        [button(ui("support.ask", lang), "support_question"), mainMenuButton(lang)],
      ],
    });
  }

  if (await tryAIAnswer()) return;

  await reply(ui("general.fallback", lang), getMainMenuKeyboard(lang, isStaff(userId)));
}

function detectAnswerLanguage(text, lang) {
  const detected = detectLanguage(text);
  return ["oromo", "amharic"].includes(detected) ? detected : lang;
}

/** The AI writes **bold** in Markdown. Everything else is escaped. */
function aiReplyToHTML(text) {
  return escapeHTML(text).replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>");
}

async function directReply(intent, text, ctx) {
  const { lang } = ctx;
  const menu = { inline_keyboard: [[mainMenuButton(lang)]] };
  switch (intent) {
  case INTENT_HELP:
    return { html: ui("help.text", lang), keyboard: menu };
  case INTENT_IDENTITY:
    return {
      html: ui("general.identity", lang),
      keyboard: { inline_keyboard: [[button(ui("nav.about", lang), "view_about"), mainMenuButton(lang)]] },
    };
  case INTENT_GOODBYE:
    return { html: escapeHTML(pickLocalizedTriggerReply("bye", lang)), keyboard: menu };
  case INTENT_THANKS:
    return { html: escapeHTML(pickLocalizedTriggerReply("thanks", lang)), keyboard: menu };
  case INTENT_TIME: {
    const time = new Date().toLocaleTimeString("en-GB", { timeZone: "Africa/Addis_Ababa", hour: "2-digit", minute: "2-digit" });
    return { html: ui("cmd.time", lang, { time }), keyboard: menu };
  }
  case INTENT_WEATHER: {
    const city = extractCity(text);
    if (!city) return { html: ui("cmd.weather_usage", lang), keyboard: menu };
    const weather = await getWeather(city);
    return { html: weather ? formatWeather(weather) : ui("cmd.weather_failed", lang), keyboard: menu };
  }
  default:
    return null;
  }
}

module.exports = { handleMessage, parseCommand, setBotUsername };
