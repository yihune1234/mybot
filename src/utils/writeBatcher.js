const { saveJSON } = require("./dataStore");
const logger = require("./logger");

/**
 * Coalesces repeated writes to the same JSON file into a single save after a
 * short delay. The hottest paths in this bot (every incoming message) used to
 * rewrite entire JSON files synchronously on each call; batching keeps the
 * same crash-safe atomic writes without the per-message cost.
 *
 * `data` is stored by reference, so the latest in-memory state is always what
 * gets flushed.
 */
const pending = new Map(); // filePath -> { data, timer }

function schedule(filePath, data, delayMs = 2000) {
  let entry = pending.get(filePath);
  if (!entry) entry = { data, timer: null };
  entry.data = data;
  if (entry.timer) clearTimeout(entry.timer);
  entry.timer = setTimeout(() => {
    pending.delete(filePath);
    doSave(filePath, entry.data);
  }, delayMs);
  pending.set(filePath, entry);
}

function doSave(filePath, data) {
  try {
    saveJSON(filePath, data);
  } catch (err) {
    logger.error(`Failed to save ${filePath}: ${err.message}`);
  }
}

/** Flush every pending write immediately and cancel their timers. */
function flush() {
  for (const [filePath, entry] of pending.entries()) {
    clearTimeout(entry.timer);
    doSave(filePath, entry.data);
  }
  pending.clear();
}

module.exports = { schedule, flush };
