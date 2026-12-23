const { loadJSON, saveJSON } = require("../utils/dataStore");
const logger = require("../utils/logger");
const { getAllUsers } = require("./userService");
const { isBlocked } = require("./blockService");
const { BROADCAST_STATE_FILE } = require("../utils/constants");

const DELAY_MS = 60; // Telegram allows about 30 messages per second in total.

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Persisted so a restart does not lose broadcast progress or leave a stuck
// "running" flag that would block future broadcasts.
let state = loadState();

function loadState() {
  try {
    const saved = loadJSON(BROADCAST_STATE_FILE, null);
    if (saved && typeof saved === "object") return saved;
  } catch (err) {
    logger.error(`Failed to load broadcast state: ${err.message}`);
  }
  return { running: false, sent: 0, failed: 0, total: 0, nextIndex: 0, html: null, keyboard: null, recipients: [] };
}

function saveState() {
  try {
    saveJSON(BROADCAST_STATE_FILE, state);
  } catch (err) {
    logger.error(`Failed to save broadcast state: ${err.message}`);
  }
}

const isBroadcastRunning = () => state.running;

const getBroadcastState = () => state;

/** Continue an interrupted broadcast from where it left off, once a bot
 * instance is available. Call after startup. */
function resumeBroadcast(bot) {
  if (!state.running) return null;
  if (state.nextIndex >= state.total) {
    state.running = false;
    saveState();
    return null;
  }
  return runBroadcastLoop(bot);
}

const getRecipients = () => getAllUsers().filter((user) => !isBlocked(user.id));

async function deliver(bot, userId, html, keyboard) {
  const send = () =>
    bot.sendMessage(userId, html, {
      parse_mode: "HTML",
      disable_web_page_preview: true,
      ...(keyboard ? { reply_markup: keyboard } : {}),
    });
  try {
    await send();
  } catch (err) {
    const retryAfter = err.response?.body?.parameters?.retry_after;
    if (!retryAfter || retryAfter > 60) throw err;
    await wait((retryAfter + 1) * 1000);
    await send();
  }
}

async function runBroadcastLoop(bot) {
  while (state.nextIndex < state.total) {
    const userId = state.recipients[state.nextIndex];
    state.nextIndex++;
    try {
      await deliver(bot, userId, state.html, state.keyboard);
      state.sent++;
    } catch (err) {
      state.failed++;
      logger.debug(`Broadcast to ${userId} failed: ${err.message}`);
    }
    // Persist progress every message so a restart loses at most one recipient.
    if (state.nextIndex % 10 === 0 || state.nextIndex >= state.total) saveState();
    await wait(DELAY_MS);
  }
  state.running = false;
  saveState();
  return { sent: state.sent, failed: state.failed };
}

/** Send one HTML message to every user who is not blocked. Progress is
 * persisted so it can resume after a restart. */
async function broadcast(bot, html, keyboard = null) {
  if (state.running) throw new Error("Another broadcast is still being sent.");

  const recipients = getRecipients();
  state = {
    running: true,
    sent: 0,
    failed: 0,
    total: recipients.length,
    nextIndex: 0,
    html,
    keyboard,
    recipients: recipients.map((user) => user.id),
  };
  saveState();

  try {
    const result = await runBroadcastLoop(bot);
    logger.info(`Broadcast finished: ${result.sent} sent, ${result.failed} failed.`);
    return result;
  } finally {
    state.running = false;
    saveState();
  }
}

module.exports = { broadcast, getRecipients, isBroadcastRunning, getBroadcastState, resumeBroadcast };
