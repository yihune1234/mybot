const logger = require("../utils/logger");
const { escapeHTML } = require("../utils/helpers");
const { ui } = require("../services/i18nService");
const { getUserState, startUserState, clearUserState } = require("../services/memoryService");
const { logAdminAction } = require("../services/actionLogService");
const leads = require("../services/leadService");
const inquiries = require("../services/inquiryService");
const { button, card, heading, inPairs, safeEditOrSend } = require("../utils/uiComponents");
const { STATE_ADMIN_REPLY } = require("../utils/constants");

/** Service requests (leads) and customer questions or feedback (inquiries). */
const PAGE_SIZE = 8;
const LEAD_LABELS = { new: "New", contacted: "Contacted", qualified: "Qualified", proposal: "Proposal sent", won: "Won", lost: "Closed" };
const INQUIRY_LABELS = { new: "New", answered: "Answered", closed: "Closed" };

const BOXES = {
  lead: {
    title: "Service Requests",
    nav: "admin_nav_leads",
    list: leads.getAllLeads,
    find: leads.getLeadById,
    idOf: (item) => item.leadId,
    labels: LEAD_LABELS,
    setStatus: leads.updateLeadStatus,
    recordReply: leads.recordLeadReply,
    summary: (item) => item.serviceType,
    original: (item) => item.projectDescription,
  },
  inq: {
    title: "Questions and Feedback",
    nav: "admin_nav_inquiries",
    list: inquiries.getAllInquiries,
    find: inquiries.getInquiryById,
    idOf: (item) => item.id,
    labels: INQUIRY_LABELS,
    setStatus: inquiries.setInquiryStatus,
    recordReply: inquiries.recordInquiryReply,
    summary: (item) => (item.type === "feedback" ? "Feedback" : "Question"),
    original: (item) => item.message,
  },
};

const show = (ctx, text, rows) => safeEditOrSend(ctx.bot, ctx.chatId, ctx.messageId || null, text, { inline_keyboard: rows });
/** A customer who wrote again comes before the ordinary status. */
const listLabel = (box, item) => (item.awaitingStaff ? "New message" : statusLabel(box, item.status));
const statusLabel = (box, status) => box.labels[status] || box.labels.new;
const dateOf = (value) => String(value || "").slice(0, 16).replace("T", " ");
const clip = (value, length) => {
  const text = String(value || "");
  return text.length > length ? `${text.slice(0, length)}...` : text;
};

function showInbox(ctx, kind, page = 0) {
  const box = BOXES[kind];
  const items = box.list();
  const lastPage = Math.max(0, Math.ceil(items.length / PAGE_SIZE) - 1);
  const current = Math.min(Math.max(0, page), lastPage);

  const counts = Object.entries(box.labels)
    .map(([_status, label]) => `${label}: ${items.filter((item) => statusLabel(box, item.status) === label).length}`)
    .join("\n");
  const waiting = items.filter((item) => item.awaitingStaff).length;
  const rows = items.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE).map((item) => [
    button(
      clip(`${listLabel(box, item)}: ${item.customerName || "Customer"} - ${box.summary(item)}`, 60),
      `admin_${kind}_detail_${box.idOf(item)}`
    ),
  ]);
  const paging = [];
  if (current > 0) paging.push(button("Previous", `admin_page_${kind}_${current - 1}`));
  if (current < lastPage) paging.push(button("Next", `admin_page_${kind}_${current + 1}`));
  if (paging.length) rows.push(paging);
  if (kind === "lead" && items.length) rows.push([button("Business Overview", "admin_nav_overview")]);
  rows.push([button("Refresh", box.nav), button("Admin Panel", "admin_nav_main")]);

  const hint = items.length ? "Select an entry to read it, reply or change its status." : "There are no entries yet.";
  return show(ctx, `${heading(box.title)}\n\n${card(`${counts}\nCustomers waiting for a reply to a new message: ${waiting}`)}\n\n${hint}`, rows);
}

function showInboxDetail(ctx, kind, id, notice = "") {
  const box = BOXES[kind];
  const item = box.find(id);
  if (!item) return showInbox(ctx, kind);

  const username = item.username ? ` (@${escapeHTML(item.username)})` : "";
  const lines = [
    `Customer: ${escapeHTML(item.customerName || "Customer")}${username}`,
    `Telegram ID: <code>${escapeHTML(item.telegramId)}</code>`,
    `Received: ${escapeHTML(dateOf(item.createdAt))} UTC`,
    `Status: ${statusLabel(box, item.status)}`,
  ];
  if (kind === "lead") {
    lines.push(
      `Service: ${escapeHTML(item.serviceType || "")}`,
      `Business type: ${escapeHTML(item.businessType || "Not given")}`,
      `Timeline or budget: ${escapeHTML(item.budgetTimeline || "")}`,
      `Contact: ${escapeHTML(item.contactInfo || "")}`
    );
  }
  const replies = (item.replies || []).slice(-4).map((reply) => {
    const sender = reply.from === "customer" ? "Customer" : "Ariiti Tech";
    return card(`<b>${sender}</b> | ${escapeHTML(dateOf(reply.sentAt))}\n${escapeHTML(clip(reply.text, 300))}`);
  });
  const text = [
    notice && `<b>${escapeHTML(notice)}</b>`,
    `${heading(`${box.summary(item)}`)}\nReference: <code>${escapeHTML(id)}</code>`,
    card(lines.join("\n")),
    `${heading("Message")}\n${card(escapeHTML(clip(box.original(item), 1500)))}`,
    replies.length && `${heading("Conversation")}\n${replies.join("\n")}`,
  ].filter(Boolean).join("\n\n");

  const statuses = Object.entries(box.labels)
    .filter(([status]) => status !== (item.status || "new"))
    .map(([status, label]) => button(`Mark: ${label}`, `admin_${kind}_status_${status}_${id}`));
  return show(ctx, text, [
    [button("Reply to Customer", `admin_${kind}_reply_${id}`, "primary")],
    ...inPairs(statuses),
    ...(kind === "lead" ? [[button("Send Status to Customer", `admin_lead_tell_${id}`)]] : []),
    [button("Back", box.nav), button("Admin Panel", "admin_nav_main")],
  ]);
}

async function setInboxStatus(ctx, kind, status, id) {
  const box = BOXES[kind];
  const item = box.labels[status] ? await box.setStatus(id, status) : null;
  if (item) logAdminAction(ctx.userId, `Marked ${id} as ${status}`);
  return showInboxDetail(ctx, kind, id, item ? `Status changed to ${box.labels[status]}.` : "");
}

/** Tell the customer the current status. Staff decide when, so a wrong tap informs nobody. */
async function tellStatus(ctx, id) {
  const lead = leads.getLeadById(id);
  if (!lead) return showInbox(ctx, "lead");
  const lang = lead.lang || "english";
  const text = ui("requests.update", lang, {
    reference: escapeHTML(id),
    service: escapeHTML(lead.serviceType || ""),
    status: ui(`status.${lead.status || "new"}`, lang),
  });
  try {
    await ctx.bot.sendMessage(lead.telegramId, text, { parse_mode: "HTML", reply_markup: { inline_keyboard: customerRows("lead", id, lang) } });
  } catch (err) {
    logger.warn(`Status message to ${lead.telegramId} failed: ${err.message}`);
    return showInboxDetail(ctx, "lead", id, "The status was not delivered. The customer may have stopped the bot. Please use their contact details.");
  }
  logAdminAction(ctx.userId, `Sent the status of ${id} to the customer`);
  return showInboxDetail(ctx, "lead", id, "The status was sent to the customer.");
}

const customerRows = (kind, id, lang) => [
  [button(ui("requests.write", lang), `req_write_${kind}_${id}`, "primary")],
  [button(ui("requests.open", lang), `req_view_${kind}_${id}`), button(ui("nav.main_menu", lang), "main_menu")],
];

function startReply(ctx, kind, id) {
  if (!BOXES[kind].find(id)) return showInbox(ctx, kind);
  startUserState(ctx.userId, STATE_ADMIN_REPLY, { kind, id });
  return show(
    ctx,
    `${heading("Reply to customer")}\nReference: <code>${escapeHTML(id)}</code>\n\nPlease send your reply. You will see a preview before it is sent.`,
    [[button("Cancel", "admin_cancel")]]
  );
}

function buildReplyMessage(box, item, id, text) {
  const lang = item.lang || "english";
  return (
    `${heading(ui("support.reply_header", lang))}\n` +
    `${ui("support.reply_reference", lang)}: <code>${escapeHTML(id)}</code>\n\n` +
    `${card(escapeHTML(text))}\n\n` +
    `<i>${ui("support.reply_original", lang)}: ${escapeHTML(clip(box.original(item), 200))}</i>`
  );
}

function showReplyPreview(ctx) {
  const { data } = getUserState(ctx.userId);
  const box = BOXES[data.kind];
  const item = box?.find(data.id);
  if (!item || !data.text) return showInbox(ctx, data.kind || "inq");
  return show(ctx, `${heading("Preview")}\n\n${buildReplyMessage(box, item, data.id, data.text)}\n\nSend another message to replace the text.`, [
    [button("Send Reply", "admin_reply_send", "success"), button("Cancel", "admin_cancel")],
  ]);
}

async function sendReply(ctx) {
  const { state, data } = getUserState(ctx.userId);
  const box = BOXES[data.kind];
  const item = box?.find(data.id);
  if (state !== STATE_ADMIN_REPLY || !item || !data.text) return showInbox(ctx, data.kind || "inq");
  // Clear first, so a second tap cannot send the reply twice.
  clearUserState(ctx.userId);

  const lang = item.lang || "english";
  try {
    await ctx.bot.sendMessage(item.telegramId, buildReplyMessage(box, item, data.id, data.text), {
      parse_mode: "HTML",
      disable_web_page_preview: true,
      reply_markup: { inline_keyboard: customerRows(data.kind, data.id, lang) },
    });
  } catch (err) {
    logger.warn(`Reply to ${item.telegramId} failed: ${err.message}`);
    return showInboxDetail(ctx, data.kind, data.id, "The reply was not delivered. The customer may have stopped the bot. Please use their contact details.");
  }
  box.recordReply(data.id, data.text, ctx.userId);
  logAdminAction(ctx.userId, `Replied to ${data.id}`);
  return showInboxDetail(ctx, data.kind, data.id, "The reply was sent.");
}

module.exports = { showInbox, showInboxDetail, setInboxStatus, tellStatus, startReply, showReplyPreview, sendReply };
