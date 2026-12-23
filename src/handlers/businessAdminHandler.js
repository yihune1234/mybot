const logger = require("../utils/logger");
const { escapeHTML, richText, formatDate } = require("../utils/helpers");
const { ui, normalizeLang } = require("../services/i18nService");
const {
  ROLE_LABELS,
  STAFF_ROLES,
  isStaff,
  isPrimaryAdmin,
  hasPermission,
  getUserRole,
  getAllStaff,
  setStaffRole,
  removeStaff,
} = require("../services/rbacService");
const {
  getConfig,
  getWelcomeMessage,
  getSocialLinks,
  removeSocialLink,
  getChannelLinks,
  removeChannelLink,
  getMenuVisibility,
  toggleMenuSection,
  toggleActivityFeed,
} = require("../services/businessConfigService");
const { getUserState, clearUserState } = require("../services/memoryService");
const { getLeadSummary } = require("../services/leadService");
const { getBusinessReport, getLeadsCSV } = require("../services/reportService");
const { getInquirySummary } = require("../services/inquiryService");
const { getCurrentMode, changeMode, getModeDisplay } = require("../services/aiModeService");
const { isAIEnabled } = require("../services/aiService");
const { getAllUsers, getUserById, getUserLanguage } = require("../services/userService");
const { getRecentLogs, logAdminAction, clearLogs } = require("../services/actionLogService");
const { applyCommandsForUser } = require("../services/commandMenuService");
const { broadcast, getRecipients, isBroadcastRunning } = require("../services/broadcastService");
const { isConnected } = require("../utils/db");
const { button, card, heading, inPairs, safeEditOrSend, sendScreen, formatAnnouncement } = require("../utils/uiComponents");
const { MODE_RULE_BASED, MODE_HYBRID, MODE_AI_ENHANCED, STATE_ADMIN_BROADCAST, ROLE_CUSTOMER } = require("../utils/constants");
const { CONTENT_TYPES, PROFILE_FIELDS, displayValue } = require("./adminContent");
const inbox = require("./adminInbox");
const input = require("./adminInputHandler");

/**
 * Admin panel. Every button is listed in ROUTES together with the permission it
 * needs, so access is checked in one place before any screen is shown.
 *
 * ctx: { bot, chatId, messageId, userId }. messageId is set when editing.
 */
const PAGE_SIZE = 10;
const MENU_LABELS = {
  about: "About Us",
  services: "Our Services",
  portfolio: "Our Projects",
  team: "Our Team",
  contact: "Contact Us",
  support: "Customer Support",
  announcements: "Announcements",
  products: "Digital Products",
  request_service: "Request a Service",
  channels: "Official Channels",
  languages: "Language",
  verify_media: "Check Image Origin",
};

const show = (ctx, text, rows) => safeEditOrSend(ctx.bot, ctx.chatId, ctx.messageId || null, text, { inline_keyboard: rows });
const panelButton = () => button("Admin Panel", "admin_nav_main");
const noticeLine = (notice) => (notice ? `<b>${escapeHTML(notice)}</b>\n\n` : "");
const clip = (value, length) => {
  const text = String(value || "");
  return text.length > length ? `${text.slice(0, length)}...` : text;
};

// ----------------------------------------------------
// Dashboard
// ----------------------------------------------------
function showAdminPanel(ctx) {
  const can = (permission) => hasPermission(ctx.userId, permission);
  const blocks = [];
  const addBlock = (title, lines) => blocks.push(`${heading(title)}\n${card(lines.map(escapeHTML).join("\n"))}`);

  if (can("manage_inquiries")) {
    addBlock("Needs attention", [
      `New service requests: ${getLeadSummary().new}`,
      `New questions and feedback: ${getInquirySummary().new}`,
      `Waiting for more than 24 hours: ${getBusinessReport().overdue}`,
    ]);
  }
  if (can("manage_content")) {
    addBlock(
      "Content",
      Object.values(CONTENT_TYPES).map((type) => {
        const items = type.list();
        return `${type.title}: ${items.filter((item) => item.isActive !== false).length} published of ${items.length}`;
      })
    );
  }
  if (can("manage_settings")) {
    addBlock("System", [
      `Registered users: ${getAllUsers().length}`,
      `Answer mode: ${getModeDisplay(getCurrentMode())}`,
      `Storage: ${isConnected() ? "MongoDB and local files" : "Local files only"}`,
    ]);
  }

  const modules = [
    ["Service Requests", "admin_nav_leads", "manage_inquiries"],
    ["Questions and Feedback", "admin_nav_inquiries", "manage_inquiries"],
    ["Business Overview", "admin_nav_overview", "manage_inquiries"],
    ["Announcements", "admin_nav_announcements", "manage_announcements"],
    ["Company Information", "admin_nav_profile", "manage_company"],
    ["Services", "admin_nav_services", "manage_content"],
    ["Projects", "admin_nav_portfolio", "manage_content"],
    ["Digital Products", "admin_nav_products", "manage_content"],
    ["Team Members", "admin_nav_team", "manage_content"],
    ["Welcome Message", "admin_nav_welcome", "manage_content"],
    ["Links and Channels", "admin_nav_links", "manage_company"],
    ["Menu Sections", "admin_nav_menu", "manage_settings"],
    ["Answers and Alerts", "admin_nav_mode", "manage_settings"],
    ["Message to All Users", "admin_nav_broadcast", "broadcast"],
    ["Admin Access", "admin_nav_admins", "manage_admins"],
    ["Activity Log", "admin_nav_logs", "view_logs"],
  ];
  const rows = inPairs(modules.filter(([, , permission]) => can(permission)).map(([label, action]) => button(label, action)));
  rows.push([button("Refresh", "admin_nav_main"), button("Main Menu", "main_menu")]);
  return show(ctx, `${heading("Ariiti Tech | Admin Panel")}\nYour role: ${ROLE_LABELS[getUserRole(ctx.userId)]}\n\n${blocks.join("\n")}\n\nPlease select a section.`, rows);
}

// ----------------------------------------------------
// Business overview
// ----------------------------------------------------
const STAGE_LABELS = { new: "New", contacted: "Contacted", qualified: "Qualified", proposal: "Proposal sent", won: "Won", lost: "Closed" };

function showOverview(ctx, notice = "") {
  const report = getBusinessReport();
  const highest = Math.max(1, ...Object.values(report.stages));
  // Equal-width text, so the bars line up.
  const stages = Object.entries(report.stages).map(([status, count]) => {
    const bar = "█".repeat(count ? Math.max(1, Math.round((count / highest) * 10)) : 0);
    return `${STAGE_LABELS[status].padEnd(13)} ${String(count).padStart(4)} ${bar}`;
  });
  const services = report.topServices.map(([name, count]) => `${escapeHTML(clip(name, 60))}: ${count}`);
  const text = [
    `${noticeLine(notice)}${heading("Business Overview")}`,
    `${heading("Service requests")}\n${card(`Last 7 days: ${report.last7}\nLast 30 days: ${report.last30}\nAll time: ${report.total}`)}`,
    `${heading("Stages")}\n<pre>${stages.join("\n")}</pre>`,
    `${heading("Results")}\n${card(
      `Won, of all decided requests: ${report.winRate === null ? "no decisions yet" : `${report.winRate}%`}\n` +
        `Waiting for our reply: ${report.waiting}\nOf these, more than 24 hours old: ${report.overdue}\n` +
        `Questions and feedback, last 30 days: ${report.inquiries30}`
    )}`,
    `${heading("Most requested, last 90 days")}\n${card(services.join("\n") || "No requests yet")}`,
  ].join("\n\n");
  return show(ctx, text, [
    [button("Service Requests", "admin_nav_leads", "primary"), button("Questions and Feedback", "admin_nav_inquiries")],
    ...(report.total ? [[button("Download Requests (Excel, CSV)", "admin_export_leads")]] : []),
    [button("Refresh", "admin_nav_overview"), panelButton()],
  ]);
}

async function exportLeads(ctx) {
  const name = `ariiti-tech-requests-${new Date().toISOString().slice(0, 10)}.csv`;
  try {
    await ctx.bot.sendDocument(
      ctx.chatId,
      getLeadsCSV(),
      { caption: "Service requests. This file contains customer contact details, so please keep it private." },
      { filename: name, contentType: "text/csv" }
    );
  } catch (err) {
    logger.error(`Export failed: ${err.message}`);
    return showOverview(ctx, "The file could not be sent. Please try again.");
  }
  logAdminAction(ctx.userId, "Downloaded the service requests");
  return showOverview({ ...ctx, messageId: null }, "The file was sent.");
}

// ----------------------------------------------------
// Services, products, projects, team and announcements
// ----------------------------------------------------
const itemName = (item) => item.name || item.title || "Untitled";
const itemStatus = (item) => (item.isActive !== false ? "Published" : "Hidden");

function showContentList(ctx, kind, page = 0, notice = "") {
  const type = CONTENT_TYPES[kind];
  const items = type.list();
  const lastPage = Math.max(0, Math.ceil(items.length / PAGE_SIZE) - 1);
  const current = Math.min(Math.max(0, page), lastPage);

  const rows = items
    .slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE)
    .map((item) => [button(clip(`${itemStatus(item)}: ${itemName(item)}`, 60), `admin_${kind}_detail_${item.id}`)]);
  const paging = [];
  if (current > 0) paging.push(button("Previous", `admin_page_${kind}_${current - 1}`));
  if (current < lastPage) paging.push(button("Next", `admin_page_${kind}_${current + 1}`));
  if (paging.length) rows.push(paging);
  rows.push([button(`Add ${type.singular}`, `admin_${kind}_add_prompt`), panelButton()]);

  const published = items.filter((item) => item.isActive !== false).length;
  const hint = items.length ? "Select an entry to edit, publish, hide or delete it." : "There are no entries yet.";
  const note = type.note ? `\n\n${escapeHTML(type.note)}` : "";
  return show(ctx, `${noticeLine(notice)}${heading(type.title)}\n\nPublished: ${published} of ${items.length}${note}\n\n${hint}`, rows);
}

function showContentDetail(ctx, kind, id, notice = "") {
  const type = CONTENT_TYPES[kind];
  const item = type.find(id);
  if (!item) return showContentList(ctx, kind, 0, "That entry no longer exists.");

  const fields = type.fields.map((field) => `<b>${escapeHTML(field.label)}</b>\n${escapeHTML(clip(displayValue(field, item[field.key]), 1500))}`);
  const isPublished = item.isActive !== false;
  const rows = [
    [button("Edit", `admin_${kind}_edit_${id}`), button(isPublished ? "Hide" : "Publish", `admin_${kind}_toggle_${id}`, isPublished ? undefined : "success")],
    [button("Delete", `admin_${kind}_del_${id}`)],
  ];
  if (kind === "ann" && isPublished && hasPermission(ctx.userId, "broadcast")) {
    rows.unshift([button("Send to All Users", `admin_ann_send_${id}`)]);
  }
  rows.push([button("Back", `admin_nav_${type.nav}`), panelButton()]);

  const status = isPublished ? "Published (customers can see it)" : "Hidden (only staff can see it)";
  return show(ctx, `${noticeLine(notice)}${heading(itemName(item))}\nStatus: ${status}\n\n${fields.join("\n\n")}`, rows);
}

function showFieldPicker(ctx, kind, id) {
  const type = CONTENT_TYPES[kind];
  const item = type.find(id);
  if (!item) return showContentList(ctx, kind);
  // The field goes in as a number, because button data is limited to 64 bytes.
  const rows = inPairs(type.fields.map((field, index) => button(field.label, `admin_${kind}_field_${index}_${id}`)));
  rows.push([button("Back", `admin_${kind}_detail_${id}`)]);
  return show(ctx, `${heading(`Edit: ${itemName(item)}`)}\n\nWhich part would you like to change?`, rows);
}

function toggleContent(ctx, kind, id) {
  const type = CONTENT_TYPES[kind];
  const item = type.toggle(id);
  if (!item) return showContentList(ctx, kind);
  logAdminAction(ctx.userId, `${item.isActive ? "Published" : "Hid"} ${type.singular} "${itemName(item)}"`);
  return showContentDetail(ctx, kind, id, item.isActive ? "Published. Customers can see it now." : "Hidden from customers.");
}

function confirmDelete(ctx, kind, id) {
  const type = CONTENT_TYPES[kind];
  const item = type.find(id);
  if (!item) return showContentList(ctx, kind);
  return show(
    ctx,
    `${heading(`Delete this ${type.singular}?`)}\n\n${escapeHTML(itemName(item))}\n\nThis cannot be undone. To remove it from the customer menu only, use Hide.`,
    [[button("Delete Permanently", `admin_${kind}_delok_${id}`, "danger"), button("Keep", `admin_${kind}_detail_${id}`)]]
  );
}

function deleteContent(ctx, kind, id) {
  const type = CONTENT_TYPES[kind];
  const item = type.find(id);
  if (!item || !type.remove(id)) return showContentList(ctx, kind);
  logAdminAction(ctx.userId, `Deleted ${type.singular} "${itemName(item)}"`);
  return showContentList(ctx, kind, 0, `"${itemName(item)}" was deleted.`);
}

// ----------------------------------------------------
// Company information, links and welcome message
// ----------------------------------------------------
function showProfile(ctx, notice = "") {
  const company = getConfig().company;
  const lines = PROFILE_FIELDS
    .filter((field) => !/(Or|Am)$/.test(field.key))
    .map((field) => `<b>${escapeHTML(field.label)}:</b> ${escapeHTML(clip(displayValue(field, company[field.key]), 250))}`);
  const rows = inPairs(PROFILE_FIELDS.map((field) => button(field.label, `admin_edit_${field.key}`)));
  rows.push([button("Links and Channels", "admin_nav_links"), panelButton()]);
  return show(
    ctx,
    `${noticeLine(notice)}${heading("Company Information")}\n\n${lines.join("\n\n")}\n\nFields without a value are not shown to customers. Select a field to change it.`,
    rows
  );
}

const linkLists = () => ({ social: getSocialLinks(), channel: getChannelLinks() });

function showLinks(ctx, notice = "") {
  const { social, channel } = linkLists();
  const describe = (links) => links.map((link) => `${escapeHTML(link.name)}\n${escapeHTML(link.url)}`).join("\n\n") || "None";
  const removeButtons = (list, links) => links.map((link, index) => button(clip(`Remove ${link.name}`, 40), `admin_link_del_${list}_${index}`));
  const rows = [
    [button("Add Channel", "admin_add_channel_prompt"), button("Add Social Page", "admin_add_social_prompt")],
    ...inPairs([...removeButtons("channel", channel), ...removeButtons("social", social)]),
    [button("Company Information", "admin_nav_profile"), panelButton()],
  ];
  return show(
    ctx,
    `${noticeLine(notice)}${heading("Links and Channels")}\n\n${heading("Telegram channels")}\n${describe(channel)}\n\n${heading("Social pages")}\n${describe(social)}`,
    rows
  );
}

function confirmLinkRemoval(ctx, list, index) {
  const link = linkLists()[list][index];
  if (!link) return showLinks(ctx);
  return show(ctx, `${heading("Remove this link?")}\n\n${escapeHTML(link.name)}\n${escapeHTML(link.url)}`, [
    [button("Remove", `admin_link_delok_${list}_${index}`, "danger"), button("Keep", "admin_nav_links")],
  ]);
}

function removeLink(ctx, list, index) {
  const link = linkLists()[list][index];
  if (!link) return showLinks(ctx);
  if (list === "social") removeSocialLink(link.name);
  else removeChannelLink(link.name);
  logAdminAction(ctx.userId, `Removed the link "${link.name}"`);
  return showLinks(ctx, `"${link.name}" was removed.`);
}

function showWelcome(ctx, notice = "") {
  const { WELCOME_LANGUAGES, WELCOME_KEYS } = input;
  const messages = Object.entries(WELCOME_LANGUAGES).map(
    ([code, label]) => `${heading(label)}\n${richText(clip(getWelcomeMessage(WELCOME_KEYS[code]), 1000))}`
  );
  return show(ctx, `${noticeLine(notice)}${heading("Welcome Message")}\n\n${messages.join("\n\n")}`, [
    ...inPairs(Object.entries(WELCOME_LANGUAGES).map(([code, label]) => button(`Edit ${label}`, `admin_edit_welcome_${code}`))),
    [panelButton()],
  ]);
}

// ----------------------------------------------------
// Settings
// ----------------------------------------------------
function showMenuSections(ctx) {
  const visibility = getMenuVisibility();
  const rows = inPairs(
    Object.entries(MENU_LABELS).map(([key, label]) => button(`${visibility[key] !== false ? "Shown" : "Hidden"}: ${label}`, `admin_toggle_menu_${key}`))
  );
  rows.push([panelButton()]);
  return show(ctx, `${heading("Menu Sections")}\n\nSelect a section to show it in the customer menu or hide it.`, rows);
}

function toggleSection(ctx, key) {
  const visible = toggleMenuSection(key);
  if (visible !== null) logAdminAction(ctx.userId, `${visible ? "Showed" : "Hid"} the menu section ${key}`);
  return showMenuSections(ctx);
}

function showSettings(ctx) {
  const current = getCurrentMode();
  const feed = getConfig().notificationPreferences.activityFeed;
  const modes = [MODE_RULE_BASED, MODE_HYBRID, MODE_AI_ENHANCED];
  const aiStatus = isAIEnabled()
    ? "An AI key is set, so AI can answer when no topic matches."
    : "No AI key is set, so the bot answers from its menus and topics in every mode.";
  const text =
    `${heading("Answers and Alerts")}\n\n` +
    `Answer mode: <b>${escapeHTML(getModeDisplay(current))}</b>\n${aiStatus}\n\n` +
    `Copies of customer messages to administrators: <b>${feed ? "On" : "Off"}</b>\n` +
    "New requests, questions and feedback are always sent to staff.";
  return show(ctx, text, [
    ...modes.filter((mode) => mode !== current).map((mode) => [button(`Use: ${getModeDisplay(mode)}`, `admin_set_mode_${mode}`)]),
    [button(feed ? "Turn Message Copies Off" : "Turn Message Copies On", "admin_toggle_feed")],
    [panelButton()],
  ]);
}

function setMode(ctx, mode) {
  if ([MODE_RULE_BASED, MODE_HYBRID, MODE_AI_ENHANCED].includes(mode)) {
    changeMode(mode);
    logAdminAction(ctx.userId, `Changed the answer mode to ${mode}`);
  }
  return showSettings(ctx);
}

function toggleFeed(ctx) {
  const enabled = toggleActivityFeed();
  logAdminAction(ctx.userId, `Turned message copies ${enabled ? "on" : "off"}`);
  return showSettings(ctx);
}

// ----------------------------------------------------
// Admin access
// ----------------------------------------------------
function personLabel(id) {
  const user = getUserById(id);
  if (!user) return String(id);
  return `${user.firstName || "User"}${user.username ? ` (@${user.username})` : ""}`;
}

function showStaff(ctx, notice = "") {
  const staff = getAllStaff();
  const lines = staff.map(
    (member) =>
      `<b>${escapeHTML(personLabel(member.id))}</b>\n<code>${member.id}</code> - ${ROLE_LABELS[member.role]}${member.isPrimary ? " (primary)" : ""}`
  );
  const rows = staff.filter((member) => !member.isPrimary).map((member) => [button(clip(personLabel(member.id), 50), `admin_staff_view_${member.id}`)]);
  rows.push([button("Add Staff Member", "admin_staff_add"), panelButton()]);
  return show(
    ctx,
    `${noticeLine(notice)}${heading("Admin Access")}\n\n${lines.join("\n\n")}\n\n` +
      "Administrator: full access.\nContent editor: company information, services, products, projects, team and announcements.\nSupport agent: service requests, questions and feedback.",
    rows
  );
}

function showStaffMember(ctx, id) {
  if (isPrimaryAdmin(id)) return showStaff(ctx, "The primary administrator account cannot be changed.");
  const role = getUserRole(id);
  const rows = STAFF_ROLES.filter((option) => option !== role).map((option) => [
    button(`Make ${ROLE_LABELS[option]}`, `admin_staff_role_${option}_${id}`),
  ]);
  if (role !== ROLE_CUSTOMER) rows.push([button("Remove Access", `admin_staff_del_${id}`)]);
  rows.push([button("Back", "admin_nav_admins"), panelButton()]);
  const current = role === ROLE_CUSTOMER ? "No access" : ROLE_LABELS[role];
  return show(ctx, `${heading(personLabel(id))}\n<code>${id}</code>\n\nCurrent access: ${current}\n\nSelect the access this person should have.`, rows);
}

async function changeStaffRole(ctx, role, id) {
  try {
    setStaffRole(id, role, ctx.userId);
  } catch (err) {
    return showStaff(ctx, err.message);
  }
  clearUserState(id);
  logAdminAction(ctx.userId, `Set the role of user ${id} to ${role}`);
  applyCommandsForUser(ctx.bot, id);
  return showStaff(ctx, `${personLabel(id)} is now: ${ROLE_LABELS[role]}.`);
}

function confirmStaffRemoval(ctx, id) {
  return show(ctx, `${heading("Remove admin access?")}\n\n${escapeHTML(personLabel(id))}\n<code>${id}</code>`, [
    [button("Remove Access", `admin_staff_delok_${id}`, "danger"), button("Keep", `admin_staff_view_${id}`)],
  ]);
}

async function removeStaffMember(ctx, id) {
  try {
    removeStaff(id, ctx.userId);
  } catch (err) {
    return showStaff(ctx, err.message);
  }
  clearUserState(id);
  logAdminAction(ctx.userId, `Removed the admin access of user ${id}`);
  applyCommandsForUser(ctx.bot, id);
  return showStaff(ctx, `The access of ${personLabel(id)} was removed.`);
}

// ----------------------------------------------------
// Messages to all users
// ----------------------------------------------------
const recipientCount = () => {
  const count = getRecipients().length;
  return `${count} ${count === 1 ? "user" : "users"}`;
};

function showBroadcastPreview(ctx) {
  const { data } = getUserState(ctx.userId);
  if (!data.text) return input.startBroadcast(ctx);
  return show(ctx, `${heading("Preview")}\n\n${richText(data.text)}\n\n<b>Recipients: ${recipientCount()}</b>\nSend another message to replace the text.`, [
    [button("Send Now", "admin_bc_send", "success"), button("Cancel", "admin_cancel")],
  ]);
}

/** Sending can take minutes, so it runs in the background and reports when done. */
async function runBroadcast(ctx, html, keyboard, description) {
  if (isBroadcastRunning()) {
    return show(ctx, "Another message is still being sent. Please wait until it has finished.", [[panelButton()]]);
  }
  logAdminAction(ctx.userId, `Started sending ${description} to ${recipientCount()}`);
  broadcast(ctx.bot, html, keyboard)
    .then(({ sent, failed }) =>
      sendScreen(ctx.bot, ctx.chatId, `${heading("Sending finished")}\n\nDelivered: ${sent}\nNot delivered: ${failed}`, { inline_keyboard: [[panelButton()]] })
    )
    .catch((err) => logger.error(`Broadcast failed: ${err.message}`));
  return show(ctx, `Sending to ${recipientCount()}. You will receive a report when it is finished.`, [[panelButton()]]);
}

function sendBroadcast(ctx) {
  const { state, data } = getUserState(ctx.userId);
  if (state !== STATE_ADMIN_BROADCAST || !data.text) return showAdminPanel(ctx);
  clearUserState(ctx.userId);
  return runBroadcast(ctx, richText(data.text), { inline_keyboard: [[button("Main Menu", "main_menu")]] }, "a message");
}

function confirmAnnouncementSend(ctx, id) {
  const item = CONTENT_TYPES.ann.find(id);
  if (!item || !item.isActive) return showContentDetail(ctx, "ann", id);
  return show(ctx, `${heading("Send this announcement to all users?")}\n\n${formatAnnouncement(item, "english")}\n\n<b>Recipients: ${recipientCount()}</b>`, [
    [button("Send Now", `admin_ann_sendok_${id}`, "success"), button("Cancel", `admin_ann_detail_${id}`)],
  ]);
}

function sendAnnouncement(ctx, id) {
  const item = CONTENT_TYPES.ann.find(id);
  if (!item || !item.isActive) return showContentDetail(ctx, "ann", id);
  const rows = [[button("Announcements", "view_announcements"), button("Main Menu", "main_menu")]];
  if (item.link) rows.unshift([{ text: "Learn More", url: item.link }]);
  return runBroadcast(ctx, formatAnnouncement(item, "english"), { inline_keyboard: rows }, `the announcement "${item.title}"`);
}

// ----------------------------------------------------
// Activity log
// ----------------------------------------------------
function describeLog(entry) {
  const who = entry.userName || entry.userId || "system";
  const what = entry.text || entry.message || entry.reason || entry.event || "";
  return `${escapeHTML(formatDate(entry.timestamp))} - ${escapeHTML(entry.category)}\n${escapeHTML(who)}: ${escapeHTML(clip(what, 120))}`;
}

function showLogs(ctx, notice = "") {
  const entries = getRecentLogs(12).map(describeLog);
  return show(ctx, `${noticeLine(notice)}${heading("Activity Log")}\n\n${entries.join("\n\n") || "There are no entries yet."}`, [
    [button("Refresh", "admin_nav_logs"), button("Clear Log", "admin_clear_logs_confirm")],
    [panelButton()],
  ]);
}

function confirmClearLogs(ctx) {
  return show(ctx, `${heading("Clear the activity log?")}\n\nAll stored entries will be deleted. This cannot be undone.`, [
    [button("Clear Log", "admin_clear_logs_execute", "danger"), button("Keep", "admin_nav_logs")],
  ]);
}

function executeClearLogs(ctx) {
  clearLogs();
  logAdminAction(ctx.userId, "Cleared the activity log");
  return showLogs(ctx, "The activity log was cleared.");
}

// ----------------------------------------------------
// Buttons
// ----------------------------------------------------
const contentPermission = ([, kind]) => CONTENT_TYPES[kind].permission;
const KIND = "(srv|prod|port|team|ann)";
const LIST = "(social|channel)";

/**
 * [pattern, permission, action, keepsForm]. The permission is a name or a
 * function of the match. keepsForm marks buttons that belong to an open form;
 * every other button closes the form.
 */
const ROUTES = [
  [/^admin_nav_main$/, "view_dashboard", showAdminPanel],
  [/^admin_cancel$/, "view_dashboard", showAdminPanel],
  ...Object.entries(CONTENT_TYPES).map(([kind, type]) => [
    new RegExp(`^admin_nav_${type.nav}$`), type.permission, (ctx) => showContentList(ctx, kind),
  ]),
  [new RegExp(`^admin_page_${KIND}_(\\d+)$`), contentPermission, (ctx, m) => showContentList(ctx, m[1], Number(m[2]))],
  [new RegExp(`^admin_${KIND}_add_prompt$`), contentPermission, (ctx, m) => input.startNewItem(ctx, m[1])],
  [new RegExp(`^admin_${KIND}_detail_(.+)$`), contentPermission, (ctx, m) => showContentDetail(ctx, m[1], m[2])],
  [new RegExp(`^admin_${KIND}_edit_(.+)$`), contentPermission, (ctx, m) => showFieldPicker(ctx, m[1], m[2])],
  [new RegExp(`^admin_${KIND}_field_(\\d+)_(.+)$`), contentPermission,
    (ctx, m) => input.startFieldEdit(ctx, m[1], m[3], CONTENT_TYPES[m[1]].fields[m[2]]?.key)],
  [new RegExp(`^admin_${KIND}_toggle_(.+)$`), contentPermission, (ctx, m) => toggleContent(ctx, m[1], m[2])],
  [new RegExp(`^admin_${KIND}_del_(.+)$`), contentPermission, (ctx, m) => confirmDelete(ctx, m[1], m[2])],
  [new RegExp(`^admin_${KIND}_delok_(.+)$`), contentPermission, (ctx, m) => deleteContent(ctx, m[1], m[2])],
  // On messages from earlier versions, where the price had its own button.
  [/^admin_srv_price_(.+)$/, "manage_content", (ctx, m) => input.startFieldEdit(ctx, "srv", m[1], "startingPrice")],
  [/^admin_ann_send_(.+)$/, "broadcast", (ctx, m) => confirmAnnouncementSend(ctx, m[1])],
  [/^admin_ann_sendok_(.+)$/, "broadcast", (ctx, m) => sendAnnouncement(ctx, m[1])],

  [/^admin_choice_(\d+)$/, "view_dashboard", (ctx, m) => input.handleFieldButton(ctx, Number(m[1])), true],
  [/^admin_skip$/, "view_dashboard", (ctx) => input.handleFieldButton(ctx), true],

  [/^admin_nav_overview$/, "manage_inquiries", (ctx) => showOverview(ctx)],
  [/^admin_export_leads$/, "manage_inquiries", exportLeads],
  [/^admin_lead_tell_(.+)$/, "manage_inquiries", (ctx, m) => inbox.tellStatus(ctx, m[1])],
  [/^admin_nav_leads$/, "manage_inquiries", (ctx) => inbox.showInbox(ctx, "lead")],
  [/^admin_nav_inquiries$/, "manage_inquiries", (ctx) => inbox.showInbox(ctx, "inq")],
  [/^admin_page_(lead|inq)_(\d+)$/, "manage_inquiries", (ctx, m) => inbox.showInbox(ctx, m[1], Number(m[2]))],
  [/^admin_(lead|inq)_detail_(.+)$/, "manage_inquiries", (ctx, m) => inbox.showInboxDetail(ctx, m[1], m[2])],
  [/^admin_(lead|inq)_status_([a-z]+)_(.+)$/, "manage_inquiries", (ctx, m) => inbox.setInboxStatus(ctx, m[1], m[2], m[3])],
  [/^admin_(lead|inq)_reply_(.+)$/, "manage_inquiries", (ctx, m) => inbox.startReply(ctx, m[1], m[2])],
  [/^admin_reply_send$/, "manage_inquiries", (ctx) => inbox.sendReply(ctx), true],

  [/^admin_nav_profile$/, "manage_company", (ctx) => showProfile(ctx)],
  [/^admin_nav_links$/, "manage_company", (ctx) => showLinks(ctx)],
  [new RegExp(`^admin_add_${LIST}_prompt$`), "manage_company", (ctx, m) => input.startLinkAdd(ctx, m[1])],
  [new RegExp(`^admin_link_del_${LIST}_(\\d+)$`), "manage_company", (ctx, m) => confirmLinkRemoval(ctx, m[1], Number(m[2]))],
  [new RegExp(`^admin_link_delok_${LIST}_(\\d+)$`), "manage_company", (ctx, m) => removeLink(ctx, m[1], Number(m[2]))],
  [/^admin_nav_welcome$/, "manage_content", (ctx) => showWelcome(ctx)],
  [/^admin_edit_welcome_(en|om|am)$/, "manage_content", (ctx, m) => input.startWelcomeEdit(ctx, m[1])],
  [/^admin_edit_hours$/, "manage_company", (ctx) => input.startProfileEdit(ctx, "operatingHours")],
  [/^admin_edit_([A-Za-z]+)$/, "manage_company", (ctx, m) => input.startProfileEdit(ctx, m[1])],

  [/^admin_nav_menu$/, "manage_settings", showMenuSections],
  [/^admin_toggle_menu_(.+)$/, "manage_settings", (ctx, m) => toggleSection(ctx, m[1])],
  [/^admin_nav_mode$/, "manage_settings", showSettings],
  [/^admin_set_mode_(.+)$/, "manage_settings", (ctx, m) => setMode(ctx, m[1])],
  [/^admin_toggle_feed$/, "manage_settings", toggleFeed],

  [/^admin_nav_admins$/, "manage_admins", (ctx) => showStaff(ctx)],
  [/^admin_staff_add$/, "manage_admins", (ctx) => input.startStaffAdd(ctx)],
  [/^admin_staff_view_(\d+)$/, "manage_admins", (ctx, m) => showStaffMember(ctx, Number(m[1]))],
  [/^admin_staff_role_([a-z]+)_(\d+)$/, "manage_admins", (ctx, m) => changeStaffRole(ctx, m[1], Number(m[2]))],
  [/^admin_staff_del_(\d+)$/, "manage_admins", (ctx, m) => confirmStaffRemoval(ctx, Number(m[1]))],
  [/^admin_staff_delok_(\d+)$/, "manage_admins", (ctx, m) => removeStaffMember(ctx, Number(m[1]))],

  [/^admin_nav_broadcast$/, "broadcast", (ctx) => input.startBroadcast(ctx)],
  [/^admin_bc_send$/, "broadcast", sendBroadcast, true],

  [/^admin_nav_logs$/, "view_logs", (ctx) => showLogs(ctx)],
  [/^admin_clear_logs_confirm$/, "view_logs", confirmClearLogs],
  [/^admin_clear_logs_execute$/, "view_logs", executeClearLogs],
  [/^admin_restart_ok$/, "manage_settings", (ctx) => require("./adminCommandHandler").restartBot(ctx)],
];

async function handleAdminCallback(action, callbackQuery, bot) {
  const userId = callbackQuery.from.id;
  const msg = callbackQuery.message;
  const answer = (options) =>
    bot.answerCallbackQuery(callbackQuery.id, options).catch((err) => logger.debug(`Could not answer callback query: ${err.message}`));

  if (!isStaff(userId)) {
    logger.warn(`User ${userId} without a role pressed ${action}.`);
    await answer({ text: "Access Denied. This section is for authorized staff.", show_alert: true });
    return true;
  }
  if (msg.chat.type && msg.chat.type !== "private") {
    const lang = normalizeLang(getUserLanguage(userId));
    await answer({ text: ui("form.private_only", lang), show_alert: true });
    return true;
  }

  let route;
  let match;
  for (const candidate of ROUTES) {
    match = action.match(candidate[0]);
    if (match) {
      route = candidate;
      break;
    }
  }
  const ctx = { bot, chatId: msg.chat.id, messageId: msg.message_id, userId };
  if (!route) {
    await answer({ text: "This button is no longer in use." });
    await showAdminPanel(ctx);
    return true;
  }

  const [, required, run, keepsForm] = route;
  const permission = typeof required === "function" ? required(match) : required;
  if (!hasPermission(userId, permission)) {
    await answer({ text: "Access Denied. Your role does not include this section.", show_alert: true });
    return true;
  }
  if (!keepsForm) clearUserState(userId);
  await answer();
  await run(ctx, match);
  return true;
}

module.exports = {
  ROUTES,
  handleAdminCallback,
  showAdminPanel,
  showContentList,
  showContentDetail,
  showProfile,
  showLinks,
  showWelcome,
  showStaffMember,
  showBroadcastPreview,
};
