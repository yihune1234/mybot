const logger = require("../utils/logger");
const { escapeHTML, richText, formatDate } = require("../utils/helpers");
const { ui } = require("../services/i18nService");
const { isStaff, hasPermission } = require("../services/rbacService");
const { getRecentLogs, getLogsByCategory, clearLogs, logAdminAction } = require("../services/actionLogService");
const { getStats: getTrackerStats, trackSystemEvent } = require("../services/eventTracker");
const { blockUser, unblockUser, isBlocked, getBlockedUsers } = require("../services/blockService");
const { getAllUsers, findUser, getGlobalStats } = require("../services/userService");
const { clearUserState, startUserState } = require("../services/memoryService");
const { getCurrentMode, getModeDisplay } = require("../services/aiModeService");
const { isConnected } = require("../utils/db");
const { button, heading, sendScreen } = require("../utils/uiComponents");
const { STATE_ADMIN_BROADCAST } = require("../utils/constants");
const { showAdminPanel, showBroadcastPreview } = require("./businessAdminHandler");
const { startBroadcast } = require("./adminInputHandler");
const { version } = require("../../package.json");

const LOG_CATEGORIES = ["user", "system", "error", "security"];
const LIST_LIMIT = 3500;

const reply = (ctx, html, rows = []) =>
  sendScreen(ctx.bot, ctx.chatId, html, { inline_keyboard: [...rows, [button("Admin Panel", "admin_nav_main")]] });

/** Join lines until the message is nearly full, then say how many are left out. */
function joinWithin(lines, separator = "\n") {
  let text = "";
  for (let i = 0; i < lines.length; i++) {
    if (text.length + lines[i].length > LIST_LIMIT) return `${text}${separator}... and ${lines.length - i} more`;
    text += (text ? separator : "") + lines[i];
  }
  return text;
}

function showLogs(ctx, args) {
  const filter = args.toLowerCase().replace(/^errors$/, "error");
  if (filter && !LOG_CATEGORIES.includes(filter)) {
    return reply(ctx, `That category does not exist. Available: ${LOG_CATEGORIES.join(", ")}.`);
  }
  const entries = filter ? getLogsByCategory(filter, 20) : getRecentLogs(20);
  const lines = entries.map((entry) => {
    const who = entry.userName || entry.userId || "system";
    const what = String(entry.text || entry.message || entry.reason || entry.event || "").slice(0, 120);
    return `${escapeHTML(formatDate(entry.timestamp))} - ${escapeHTML(entry.category)}\n${escapeHTML(who)}: ${escapeHTML(what)}`;
  });
  return reply(ctx, `${heading("Activity Log")}\n\n${joinWithin(lines, "\n\n") || "There are no entries yet."}`);
}

function showUsers(ctx) {
  const users = getAllUsers();
  const lines = users.map((user) => {
    const username = user.username ? ` (@${escapeHTML(user.username)})` : "";
    return `<code>${user.id}</code> - ${escapeHTML(user.firstName || "No name")}${username}${isBlocked(user.id) ? " - blocked" : ""}`;
  });
  return reply(ctx, `${heading("Registered Users")}\nTotal: ${users.length}\n\n${joinWithin(lines) || "There are no users yet."}`);
}

function showUser(ctx, args) {
  if (!args) return reply(ctx, "Usage: /getuser user ID or @username");
  const user = findUser(args.replace(/^@/, ""));
  if (!user) return reply(ctx, "That user was not found.");
  return reply(
    ctx,
    `${heading(`User ${user.id}`)}\n\nFirst visit: ${formatDate(user.firstSeen)}\nLast visit: ${formatDate(user.lastSeen)}\n` +
      `Messages: ${user.messageCount}\nLanguage: ${escapeHTML(user.preferredLanguage || user.language || "unknown")}\n` +
      `Blocked: ${isBlocked(user.id) ? "Yes" : "No"}`
  );
}

function showGlobalStats(ctx) {
  const stats = getGlobalStats();
  return reply(
    ctx,
    `${heading("Usage Summary")}\n\nUsers: ${stats.totalUsers}\nMessages: ${stats.totalMessages}\n\n${heading("Most active users")}\n${escapeHTML(
      stats.topUsers.join("\n") || "None"
    )}`
  );
}

function block(ctx, args) {
  const [, id, reason] = args.match(/^(\d+)(?:\s+([\s\S]+))?$/) || [];
  if (!id) return reply(ctx, "Usage: /block user ID, then the reason");
  if (isStaff(id)) return reply(ctx, "A staff member cannot be blocked. Remove their access first.");
  const text = (reason || "No reason given").slice(0, 300);
  blockUser(Number(id), text, ctx.userId);
  logAdminAction(ctx.userId, `Blocked user ${id}. Reason: ${text}`);
  return reply(ctx, `User <code>${id}</code> was blocked.\nReason: ${escapeHTML(text)}`);
}

function unblock(ctx, args) {
  if (!/^\d+$/.test(args)) return reply(ctx, "Usage: /unblock user ID");
  if (!unblockUser(Number(args))) return reply(ctx, `User <code>${args}</code> is not blocked.`);
  logAdminAction(ctx.userId, `Unblocked user ${args}`);
  return reply(ctx, `User <code>${args}</code> was unblocked.`);
}

function showBlocked(ctx) {
  const entries = Object.entries(getBlockedUsers());
  const lines = entries.map(([id, entry]) => `<code>${id}</code> - ${escapeHTML(entry.reason)}`);
  return reply(ctx, `${heading("Blocked Users")}\nTotal: ${entries.length}\n\n${joinWithin(lines) || "No users are blocked."}`);
}

function confirmClearLogs(ctx) {
  return reply(ctx, `${heading("Clear the activity log?")}\n\nAll stored entries will be deleted. This cannot be undone.`, [
    [button("Clear Log", "admin_clear_logs_execute"), button("Keep", "admin_nav_logs")],
  ]);
}

function showSystemInfo(ctx) {
  const stats = getTrackerStats();
  const hours = Math.floor(stats.uptime / 3600);
  const minutes = Math.floor((stats.uptime % 3600) / 60);
  const memory = Math.round(process.memoryUsage().rss / 1024 / 1024);
  return reply(
    ctx,
    `${heading("System Information")}\n\nBot version: ${version}\nNode.js: ${process.version}\nRunning for: ${hours} h ${minutes} min\nMemory: ${memory} MB\n` +
      `Storage: ${isConnected() ? "MongoDB and local files" : "Local files only"}\nAnswer mode: ${escapeHTML(getModeDisplay(getCurrentMode()))}\n\n` +
      `Messages since start: ${stats.messageCount}\nCommands since start: ${stats.commandCount}\nErrors since start: ${stats.errorCount}`
  );
}

function confirmRestart(ctx) {
  return reply(
    ctx,
    `${heading("Restart the bot?")}\n\nThe process will stop. It starts again only if your hosting service or process manager restarts stopped programs.`,
    [[button("Restart", "admin_restart_ok"), button("Cancel", "admin_nav_main")]]
  );
}

async function restartBot(ctx) {
  logAdminAction(ctx.userId, "Restarted the bot");
  trackSystemEvent("bot_restart", `Restart requested by ${ctx.userId}`);
  await sendScreen(ctx.bot, ctx.chatId, "The bot is restarting. Please wait a moment.");
  // The delay lets Telegram record this update as handled, so it is not sent again.
  setTimeout(() => process.emit("botRestart"), 2000);
}

function previewBroadcast(ctx, args) {
  if (!args) return startBroadcast(ctx);
  if (args.length > 3000) return reply(ctx, "A message to all users can have up to 3000 characters.");
  startUserState(ctx.userId, STATE_ADMIN_BROADCAST, { text: args });
  return showBroadcastPreview(ctx);
}

/** command: [permission, action] */
const COMMANDS = {
  admin: ["view_dashboard", showAdminPanel],
  logs: ["view_logs", showLogs],
  clearlogs: ["view_logs", confirmClearLogs],
  users: ["manage_users", showUsers],
  getuser: ["manage_users", showUser],
  statsall: ["manage_users", showGlobalStats],
  block: ["manage_users", block],
  unblock: ["manage_users", unblock],
  blocked: ["manage_users", showBlocked],
  broadcast: ["broadcast", previewBroadcast],
  sys_info: ["manage_settings", showSystemInfo],
  bot_restart: ["manage_settings", confirmRestart],
};

/**
 * Runs a staff command. Returns false for everyone else, so customers get the
 * same answer as for a command that does not exist.
 */
async function handleAdminCommand(command, args, ctx) {
  const entry = Object.hasOwn(COMMANDS, command) ? COMMANDS[command] : null;
  if (!entry || !isStaff(ctx.userId)) return false;

  const [permission, run] = entry;
  if (!ctx.isPrivate) {
    await sendScreen(ctx.bot, ctx.chatId, ui("form.private_only", ctx.lang));
    return true;
  }
  if (!hasPermission(ctx.userId, permission)) {
    await reply(ctx, "Your role does not include this command.");
    return true;
  }
  clearUserState(ctx.userId);
  await run(ctx, args);
  logger.info(`Staff member ${ctx.userId} used /${command}`);
  return true;
}

module.exports = { COMMANDS, handleAdminCommand, restartBot };
