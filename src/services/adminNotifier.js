const logger = require("../utils/logger");
const { escapeHTML } = require("../utils/helpers");
const { isAdmin, getAdminIds, getStaffIdsWithPermission } = require("./rbacService");
const { getConfig } = require("./businessConfigService");

let bot = null;

function init(botInstance) {
  bot = botInstance;
}

/** Shorten before escaping, so an HTML entity is never cut in half. */
function clip(value, length = 300) {
  const text = String(value ?? "");
  return escapeHTML(text.length > length ? `${text.slice(0, length)}...` : text);
}

const now = () => new Date().toLocaleString("en-GB", { timeZone: "Africa/Addis_Ababa" });
const person = (userId, name, username) =>
  `${clip(name, 60)}${username ? ` (@${escapeHTML(username)})` : ""}, ID <code>${userId}</code>`;

async function sendTo(ids, message, keyboard) {
  if (!bot) return;
  for (const id of ids) {
    try {
      await bot.sendMessage(id, message, {
        parse_mode: "HTML",
        disable_web_page_preview: true,
        ...(keyboard ? { reply_markup: keyboard } : {}),
      });
    } catch (err) {
      logger.debug(`Notification to ${id} skipped: ${err.message}`);
    }
  }
}

const sendToAdmin = (message) => sendTo(getAdminIds(), message);

/** Copies of ordinary customer activity. Administrators can turn these off. */
async function sendToActivityFeed(message) {
  if (getConfig().notificationPreferences.activityFeed) await sendToAdmin(message);
}

const notifyNewUser = (userId, userName, username, language) =>
  sendToActivityFeed(`<b>New user</b>\n${person(userId, userName, username)}\nTelegram language: ${clip(language || "unknown")}\n${now()}`);

const notifyLanguageSelection = (userId, userName, language) =>
  sendToActivityFeed(`<b>Language selected</b>\n${person(userId, userName)}\nLanguage: ${clip(language)}`);

const notifyUserAction = (userId, userName, username, text, type, language) =>
  sendToActivityFeed(
    `<b>Customer ${clip(type)}</b>\n${person(userId, userName, username)}\nLanguage: ${clip(language || "unknown")}\n\n${clip(text)}`
  );

const notifyBotReply = (userId, userName, userText, botReply) =>
  sendToActivityFeed(
    `<b>Automatic reply</b>\n${person(userId, userName)}\n\nCustomer: ${clip(userText, 200)}\n\nReply: ${clip(String(botReply).replace(/<[^>]+>/g, ""), 500)}`
  );

const notifyError = (source, userId, message) =>
  sendToAdmin(`<b>Error</b>\nSource: ${clip(source)}\nUser: <code>${clip(userId || "system")}</code>\n${clip(message, 1000)}\n${now()}`);

const notifySecurity = (userId, userName, reason) =>
  sendToAdmin(`<b>Security alert</b>\n${person(userId, userName)}\n${clip(reason)}\n${now()}`);

const notifySystem = (event, details) =>
  sendToAdmin(`<b>System event: ${clip(event)}</b>\n${clip(details, 1000)}\n${now()}`);

async function notifyQuoteRequest(lead) {
  const message =
    `<b>New service request</b>\n${person(lead.telegramId, lead.customerName, lead.username)}\n` +
    `Reference: <code>${clip(lead.leadId)}</code>\n\n<blockquote>` +
    `<b>Service:</b> ${clip(lead.serviceType)}\n` +
    `<b>Business type:</b> ${clip(lead.businessType || "Not given")}\n` +
    `<b>Requirements:</b> ${clip(lead.projectDescription, 1500)}\n` +
    `<b>Timeline or budget:</b> ${clip(lead.budgetTimeline)}\n` +
    `<b>Contact:</b> ${clip(lead.contactInfo)}</blockquote>`;
  await sendTo(getStaffIdsWithPermission("manage_inquiries"), message, {
    inline_keyboard: [[{ text: "Open Request", style: "primary", callback_data: `admin_lead_detail_${lead.leadId}` }]],
  });
}

async function notifyInquiry(inquiry) {
  const message =
    `<b>New ${clip(inquiry.type)}</b>\n${person(inquiry.telegramId, inquiry.customerName, inquiry.username)}\n` +
    `Reference: <code>${clip(inquiry.id)}</code>\n\n<blockquote>${clip(inquiry.message, 1500)}</blockquote>`;
  await sendTo(getStaffIdsWithPermission("manage_inquiries"), message, {
    inline_keyboard: [[{ text: "Open and Reply", style: "primary", callback_data: `admin_inq_detail_${inquiry.id}` }]],
  });
}

/** The customer added a message to a request they sent earlier. */
async function notifyCustomerMessage(request, text) {
  const message =
    `<b>New message about a request</b>\n${person(request.telegramId, request.customerName, request.username)}\n` +
    `Reference: <code>${clip(request.id)}</code>\n\n<blockquote>${clip(text, 1500)}</blockquote>`;
  await sendTo(getStaffIdsWithPermission("manage_inquiries"), message, {
    inline_keyboard: [[{ text: "Open and Reply", style: "primary", callback_data: `admin_${request.kind}_detail_${request.id}` }]],
  });
}

const notifyAIHandledInquiry = (userId, userName, username, question, answer) =>
  sendTo(
    getStaffIdsWithPermission("manage_inquiries"),
    `<b>Possible sales inquiry, answered automatically</b>\n${person(userId, userName, username)}\n\n` +
      `Question: ${clip(question)}\n\nReply: ${clip(answer, 500)}`
  );

module.exports = {
  init,
  isAdmin,
  sendToAdmin,
  notifyNewUser,
  notifyLanguageSelection,
  notifyUserAction,
  notifyBotReply,
  notifyError,
  notifySecurity,
  notifySystem,
  notifyQuoteRequest,
  notifyInquiry,
  notifyCustomerMessage,
  notifyAIHandledInquiry,
};
