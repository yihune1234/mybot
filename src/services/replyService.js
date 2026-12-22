const { REPLIES_FILE } = require("../utils/constants");
const logger = require("../utils/logger");

let replies = null;
const lastPicked = new Map();

function loadReplies(filePath = REPLIES_FILE) {
  try {
    replies = require(filePath);
  } catch (err) {
    logger.error(`Failed to load ${filePath}: ${err.message}`);
    replies = { triggerReplies: {} };
  }
  return replies;
}

function getReplies() {
  return replies || loadReplies();
}

/** Pick a reply, avoiding the one used last for the same key. */
function pickVariation(list, cacheKey) {
  if (!list || list.length === 0) return null;
  let index = Math.floor(Math.random() * list.length);
  if (index === lastPicked.get(cacheKey)) index = (index + 1) % list.length;
  lastPicked.set(cacheKey, index);
  return list[index];
}

function pickLocalizedTriggerReply(key, lang = "english") {
  const trigger = getReplies().triggerReplies?.[key];
  if (!trigger) return null;
  const list = trigger[lang] || trigger.english;
  return pickVariation(list, `${key}_${lang}`);
}

/** Find a prepared reply for the text. Matches whole words, not parts of words. */
function matchTriggerReply(text, lang = "english") {
  const words = ` ${String(text).toLowerCase().replace(/[^\p{L}\p{N}']+/gu, " ").trim()} `;
  const key = Object.keys(getReplies().triggerReplies || {})
    .sort((a, b) => b.length - a.length)
    .find((candidate) => words.includes(` ${candidate} `));
  return key ? pickLocalizedTriggerReply(key, lang) : null;
}

function reloadReplies(filePath = REPLIES_FILE) {
  delete require.cache[require.resolve(filePath)];
  lastPicked.clear();
  return loadReplies(filePath);
}

module.exports = {
  loadReplies,
  getReplies,
  pickLocalizedTriggerReply,
  matchTriggerReply,
  reloadReplies,
};
