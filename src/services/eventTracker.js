const { getUserState } = require("./memoryService");
const { logUserMessage, logSystemEvent, logError } = require("./actionLogService");
const {
  notifyNewUser,
  notifyLanguageSelection,
  notifyUserAction,
  notifyError,
  notifySystem,
  notifyBotReply,
} = require("./adminNotifier");
const { isStaff } = require("./rbacService");

let startupTime = Date.now();
let messageCount = 0;
let commandCount = 0;
let errorCount = 0;

function trackMessage(msg, language, isFirstMessage = false) {
  const userId = msg.from?.id;
  const userName = msg.from?.first_name || "unknown";
  const username = msg.from?.username || "";
  const text = msg.text || msg.caption || "[non-text message]";
  const type = text.startsWith("/") ? "command" : "message";

  messageCount++;
  if (type === "command") commandCount++;
  logUserMessage(userId, userName, username, text, type, language);

  if (isFirstMessage) notifyNewUser(userId, userName, username, msg.from?.language_code);
  // Form answers are not repeated here: staff get the finished form as one alert.
  if (!isStaff(userId) && !getUserState(userId).state) notifyUserAction(userId, userName, username, text, type, language);
}

function trackLanguageSelection(userId, userName, language) {
  notifyLanguageSelection(userId, userName, language);
}

function trackBotReply(userId, userName, userText, botReply) {
  if (!isStaff(userId)) notifyBotReply(userId, userName, userText, botReply);
}

function trackError(source, userId, errMessage) {
  errorCount++;
  logError(source, errMessage, null);
  notifyError(source, userId, errMessage);
}

function trackSystemEvent(event, details) {
  logSystemEvent(event, details);
  notifySystem(event, details);
}

function getStats() {
  const uptime = Math.floor((Date.now() - startupTime) / 1000);
  return {
    uptime,
    messageCount,
    commandCount,
    errorCount,
    startupTime: new Date(startupTime).toISOString(),
  };
}

module.exports = {
  trackMessage,
  trackLanguageSelection,
  trackBotReply,
  trackError,
  trackSystemEvent,
  getStats,
};
