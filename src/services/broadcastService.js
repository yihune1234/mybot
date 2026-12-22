const logger = require("../utils/logger");
const { getAllUsers } = require("./userService");
const { isBlocked } = require("./blockService");

const DELAY_MS = 60; // Telegram allows about 30 messages per second in total.

let running = false;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const isBroadcastRunning = () => running;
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

/** Send one HTML message to every user who is not blocked. */
async function broadcast(bot, html, keyboard = null) {
  if (running) throw new Error("Another broadcast is still being sent.");
  running = true;
  const result = { sent: 0, failed: 0 };
  try {
    for (const user of getRecipients()) {
      try {
        await deliver(bot, user.id, html, keyboard);
        result.sent++;
      } catch (err) {
        // Usually a user who stopped the bot.
        result.failed++;
        logger.debug(`Broadcast to ${user.id} failed: ${err.message}`);
      }
      await wait(DELAY_MS);
    }
  } finally {
    running = false;
  }
  logger.info(`Broadcast finished: ${result.sent} sent, ${result.failed} failed.`);
  return result;
}

module.exports = { broadcast, getRecipients, isBroadcastRunning };
