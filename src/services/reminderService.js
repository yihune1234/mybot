const { loadJSON, saveJSON } = require("../utils/dataStore");
const logger = require("../utils/logger");
const { escapeHTML } = require("../utils/helpers");
const { ui } = require("./i18nService");
const { REMINDER_MAX_MS, REMINDERS_FILE } = require("../utils/constants");

let reminders = {};
let reminderCounter = 0;

function loadReminders() {
  try {
    return loadJSON(REMINDERS_FILE, {});
  } catch (err) {
    logger.error(`Failed to load reminders: ${err.message}`);
    return {};
  }
}

function saveReminders() {
  const toStore = {};
  for (const [id, r] of Object.entries(reminders)) {
    // `timeout` and `bot` are runtime-only and are not persisted.
    toStore[id] = {
      id: r.id,
      userId: r.userId,
      chatId: r.chatId,
      text: r.text,
      delayMs: r.delayMs,
      lang: r.lang,
      createdAt: r.createdAt,
    };
  }
  try {
    saveJSON(REMINDERS_FILE, toStore);
  } catch (err) {
    logger.error(`Failed to save reminders: ${err.message}`);
  }
}

function recomputeCounter() {
  const ids = Object.keys(reminders).map(Number).filter(Number.isFinite);
  reminderCounter = ids.length ? Math.max(...ids) : 0;
}

function startTimer(r) {
  const remaining = r.createdAt + r.delayMs - Date.now();
  if (remaining > 0) {
    r.timeout = setTimeout(() => fireReminder(r), remaining);
  } else {
    // Due while the bot was down: fire on the next tick.
    setTimeout(() => fireReminder(r), 0);
  }
}

async function fireReminder(r) {
  try {
    await r.bot.sendMessage(r.chatId, `<b>${ui("cmd.reminder", r.lang)}</b>\n${escapeHTML(r.text)}`, {
      parse_mode: "HTML",
    });
    logger.info(`Reminder #${r.id} fired for user ${r.userId}: ${r.text}`);
  } catch (err) {
    logger.error(`Reminder #${r.id} send error: ${err.message}`);
  }
  delete reminders[r.id];
  saveReminders();
}

function setReminder(userId, chatId, delayMs, text, bot, lang = "english") {
  if (delayMs > REMINDER_MAX_MS) return null;

  const id = ++reminderCounter;
  const r = {
    id,
    userId,
    chatId,
    text,
    delayMs,
    lang,
    bot,
    createdAt: Date.now(),
  };
  startTimer(r);
  reminders[id] = r;
  saveReminders();
  return id;
}

/** Rebuild timers for persisted reminders using the current bot instance.
 * Call after startup so reminders survive a crash/restart. Reminders that were
 * due while the bot was down fire shortly after reattachment. */
function reattachReminders(bot) {
  for (const r of Object.values(reminders)) {
    if (r.bot === bot) continue;
    r.bot = bot;
    startTimer(r);
  }
}

function stopReminderTimers() {
  for (const id of Object.keys(reminders)) {
    clearTimeout(reminders[id].timeout);
    delete reminders[id].timeout;
  }
}

function clearAllReminders() {
  stopReminderTimers();
  reminders = {};
  reminderCounter = 0;
  try {
    saveJSON(REMINDERS_FILE, {});
  } catch (err) {
    logger.error(`Failed to clear reminders: ${err.message}`);
  }
}

function getActiveReminders(userId) {
  return Object.values(reminders).filter((r) => r.userId === userId);
}

// Load persisted reminders on module load. Timers are built when
// reattachReminders(bot) runs after startup.
reminders = loadReminders();
recomputeCounter();

module.exports = { setReminder, stopReminderTimers, clearAllReminders, getActiveReminders, reattachReminders };
