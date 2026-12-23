require("dotenv").config();

const crypto = require("crypto");
const http = require("http");
const TelegramBot = require("node-telegram-bot-api");
const logger = require("./src/utils/logger");
const { PORT, REPLIES_FILE, MEMORY_FILE, STATS_FILE, USER_LIST_FILE } = require("./src/utils/constants");
const { saveJSON } = require("./src/utils/dataStore");
const { connectDB, disconnectDB } = require("./src/utils/db");
const { loadReplies } = require("./src/services/replyService");
const { loadTranslations, ui, normalizeLang } = require("./src/services/i18nService");
const { clearAllReminders } = require("./src/services/reminderService");
const { getAllMemories } = require("./src/services/memoryService");
const { trackUser, getStats, getAllUsers, getUserLanguage } = require("./src/services/userService");
const { init: initNotifier } = require("./src/services/adminNotifier");
const { trackError, trackSystemEvent } = require("./src/services/eventTracker");
const { isBlocked } = require("./src/services/blockService");
const { flushPendingWrites } = require("./src/services/contentStore");
const { enableBanners, serveBanner } = require("./src/services/bannerService");
const { registerCommands } = require("./src/services/commandMenuService");
const { handleMessage, setBotUsername } = require("./src/handlers/messageHandler");
const { handleCallback } = require("./src/handlers/callbackHandler");
const { mainMenuButton, sendScreen } = require("./src/utils/uiComponents");

const TOKEN = (process.env.TELEGRAM_BOT_TOKEN || "").trim();
if (!TOKEN) {
  console.error("TELEGRAM_BOT_TOKEN is not set. The bot cannot start.");
  process.exit(1);
}

/** Render sets RENDER_EXTERNAL_URL itself, so PUBLIC_URL is only needed on other hosts. */
function getPublicUrl() {
  const url = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || "").trim().replace(/\/+$/, "");
  return url && !/^https?:\/\//i.test(url) ? `https://${url}` : url;
}

const PUBLIC_URL = getPublicUrl();
const useWebhook = !!PUBLIC_URL;
// Telegram sends this value with every update, which proves where the update came from.
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET || crypto.createHash("sha256").update(`webhook:${TOKEN}`).digest("hex");
const WEBHOOK_BODY_LIMIT = 1024 * 1024;
const WEBHOOK_ATTEMPTS = 5;
const WEBHOOK_RETRY_MS = 3000;
const DB_START_WAIT_MS = 10000;
const SHUTDOWN_TIMEOUT_MS = 8000;

const PROFILE = {
  description:
    "The official digital communication channel of Ariiti Tech. Find company information, services and projects, read announcements, and contact our team for support.",
  short_description: "Ariiti Tech - Building digital solutions for better businesses.",
};

loadReplies(REPLIES_FILE);
loadTranslations();

const bot = new TelegramBot(TOKEN, useWebhook ? {} : { polling: { autoStart: false } });
initNotifier(bot);
enableBanners(PUBLIC_URL);

// ----------------------------------------------------
// Updates
// ----------------------------------------------------
async function apologize(chatId, from) {
  const lang = normalizeLang(getUserLanguage(from.id) || from.language_code);
  await sendScreen(bot, chatId, ui("general.error", lang), { inline_keyboard: [[mainMenuButton(lang)]] });
}

bot.on("message", async (msg) => {
  if (!msg.from || msg.from.is_bot || isBlocked(msg.from.id)) return;
  try {
    await handleMessage(msg, bot);
  } catch (err) {
    logger.error(`Unhandled error in message handler: ${err.stack || err.message}`);
    trackError("messageHandler", msg.from.id, err.message);
    if (!msg.chat.type || msg.chat.type === "private") await apologize(msg.chat.id, msg.from);
  }
});

bot.on("callback_query", async (callbackQuery) => {
  const { from, message } = callbackQuery;
  if (isBlocked(from.id)) {
    const lang = normalizeLang(getUserLanguage(from.id) || from.language_code);
    await bot.answerCallbackQuery(callbackQuery.id, { text: ui("general.blocked", lang), show_alert: true }).catch(() => {});
    return;
  }
  try {
    trackUser(callbackQuery);
    await handleCallback(callbackQuery, bot);
  } catch (err) {
    logger.error(`Unhandled error in callback handler: ${err.stack || err.message}`);
    trackError("callbackHandler", from.id, err.message);
    await bot.answerCallbackQuery(callbackQuery.id).catch(() => {});
    if (message) await apologize(message.chat.id, from);
  }
});

// The library keeps polling after an error, so this only needs to report it.
let pollingWarnings = 0;
let lastPollingWarning = 0;
bot.on("polling_error", (err) => {
  const message = String(err.message);
  if (Date.now() - lastPollingWarning > 60000) pollingWarnings = 0;
  lastPollingWarning = Date.now();
  if (++pollingWarnings > 1 && pollingWarnings % 20) return;
  if (message.includes("409")) logger.warn("Telegram reports that another copy of this bot is running with the same token.");
  else logger.warn(`Polling problem, retrying: ${message}`);
});

// ----------------------------------------------------
// HTTP: webhook and health check
// ----------------------------------------------------
function hasValidSecret(req) {
  const received = Buffer.from(String(req.headers["x-telegram-bot-api-secret-token"] || ""));
  const expected = Buffer.from(WEBHOOK_SECRET);
  return received.length === expected.length && crypto.timingSafeEqual(received, expected);
}

// Render starts a sleeping bot when a message arrives, so the first update can come
// before the stored content is loaded. Updates wait here until it is.
let isReady = false;
let markReady;
const ready = new Promise((resolve) => {
  markReady = () => {
    isReady = true;
    resolve();
  };
});

function receiveWebhook(req, res) {
  const finish = (status) => {
    if (res.writableEnded) return;
    res.writeHead(status);
    res.end();
  };
  if (!hasValidSecret(req)) {
    req.resume();
    finish(401);
    return;
  }
  const chunks = [];
  let size = 0;
  req.on("data", (chunk) => {
    size += chunk.length;
    if (size <= WEBHOOK_BODY_LIMIT) chunks.push(chunk);
  });
  req.on("end", async () => {
    if (size > WEBHOOK_BODY_LIMIT) return finish(413);
    let update;
    try {
      update = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch (_) {
      return finish(400);
    }
    await ready;
    // Always confirm a valid update. Otherwise Telegram sends it again and again.
    finish(200);
    try {
      bot.processUpdate(update);
    } catch (err) {
      logger.error(`Webhook processing error: ${err.message}`);
    }
  });
}

const server = http.createServer((req, res) => {
  if (useWebhook && req.method === "POST" && req.url === "/webhook") {
    receiveWebhook(req, res);
    return;
  }
  if (serveBanner(req, res)) return;
  // The host sends traffic to a new version only after this answers 200.
  res.writeHead(isReady ? 200 : 503, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ status: isReady ? "ok" : "starting", uptime: process.uptime() }));
});

server.on("error", (err) => {
  if (err.code === "EADDRINUSE" && !useWebhook) {
    // With polling the port is only a health check, so another port is fine.
    const nextPort = Number(PORT) + 10;
    logger.warn(`Port ${PORT} is in use. Trying port ${nextPort} for the health check.`);
    server.listen(nextPort, "0.0.0.0");
    return;
  }
  logger.error(`HTTP server error: ${err.message}`);
  if (useWebhook) process.exit(1);
});

// ----------------------------------------------------
// Start and stop
// ----------------------------------------------------
async function updateTelegramProfile() {
  const steps = {
    commands: () => registerCommands(bot),
    description: () => bot.setMyDescription({ description: PROFILE.description }),
    "short description": () => bot.setMyShortDescription({ short_description: PROFILE.short_description }),
  };
  for (const [name, step] of Object.entries(steps)) {
    try {
      await step();
    } catch (err) {
      logger.warn(`Could not update the bot's ${name}: ${err.message}`);
    }
  }
}

/** A new host name can take a moment to become visible to Telegram, so this tries again. */
async function registerWebhook() {
  for (let attempt = 1; ; attempt++) {
    try {
      await bot.setWebHook(`${PUBLIC_URL}/webhook`, { secret_token: WEBHOOK_SECRET });
      return;
    } catch (err) {
      const status = err.response?.statusCode;
      if (status === 401 || status === 404) throw new Error("Telegram does not accept TELEGRAM_BOT_TOKEN. Copy the token from @BotFather again.");
      if (attempt >= WEBHOOK_ATTEMPTS) throw err;
      logger.warn(`Could not set the webhook (attempt ${attempt} of ${WEBHOOK_ATTEMPTS}): ${err.message}`);
      await new Promise((resolve) => setTimeout(resolve, WEBHOOK_RETRY_MS));
    }
  }
}

async function start() {
  server.listen(PORT, "0.0.0.0", () => logger.info(`HTTP server listening on port ${server.address().port}`));

  // Load stored content before answering, but do not wait long for a slow database.
  let timer;
  await Promise.race([connectDB(), new Promise((resolve) => { timer = setTimeout(resolve, DB_START_WAIT_MS); })]);
  clearTimeout(timer);

  try {
    setBotUsername((await bot.getMe()).username);
  } catch (err) {
    logger.warn(`Could not read the bot's profile: ${err.message}`);
  }

  markReady();

  if (useWebhook) {
    try {
      await registerWebhook();
    } catch (err) {
      logger.error(`Failed to set the webhook at ${PUBLIC_URL}/webhook: ${err.message}`);
      process.exit(1);
    }
  } else {
    // This resolves only after the first long poll, so it is not awaited.
    bot.startPolling().catch((err) => logger.warn(`Polling start: ${err.message}`));
  }

  const mode = useWebhook ? "webhook" : "polling";
  logger.info(`Bot started with ${mode}.`);
  trackSystemEvent("bot_start", `Bot started with ${mode}`);
  await updateTelegramProfile();
}

let isStopping = false;

async function shutdown(reason, exitCode = 0) {
  if (isStopping) return;
  isStopping = true;
  logger.info(`Stopping (${reason}). Saving data.`);
  setTimeout(() => process.exit(exitCode), SHUTDOWN_TIMEOUT_MS).unref();

  clearAllReminders();
  saveJSON(MEMORY_FILE, getAllMemories());
  saveJSON(STATS_FILE, getStats());
  saveJSON(USER_LIST_FILE, getAllUsers());
  try {
    if (!useWebhook) await bot.stopPolling({ cancel: true });
    server.close();
    await flushPendingWrites();
    await disconnectDB();
  } catch (err) {
    logger.warn(`Problem while stopping: ${err.message}`);
  }
  logger.info("All data saved.");
  process.exit(exitCode);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
// A non-zero code tells process managers to start the bot again.
process.on("botRestart", () => shutdown("restart requested by an administrator", 1));
process.on("unhandledRejection", (reason) => {
  const message = reason instanceof Error ? reason.stack : String(reason);
  logger.error(`Unhandled rejection: ${message}`);
  trackError("unhandledRejection", "system", message);
});

start().catch((err) => {
  logger.error(`The bot could not start: ${err.stack || err.message}`);
  process.exit(1);
});
