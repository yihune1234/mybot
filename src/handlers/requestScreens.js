const { escapeHTML } = require("../utils/helpers");
const { ui } = require("../services/i18nService");
const { getRequestsOf, findRequest } = require("../services/customerRequestService");
const { button, card, heading, mainMenuButton } = require("../utils/uiComponents");
const { getMenuVisibility } = require("../services/businessConfigService");

/** "My Requests": the customer follows their own requests and the replies to them. */
const LIST_SIZE = 8;
const CONVERSATION_SIZE = 5;

const clip = (value, length) => {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  return text.length > length ? `${text.slice(0, length)}...` : text;
};
const dateOf = (value) => String(value || "").slice(0, 10);
const statusOf = (request, lang) => ui(`status.${request.status}`, lang);
const titleOf = (request, lang) => (request.type === "service" ? request.title : ui(`requests.type_${request.type}`, lang));

function getRequestsText(lang, ctx) {
  const total = getRequestsOf(ctx.userId).length;
  const more = total > LIST_SIZE ? `\n\n${ui("requests.latest", lang, { count: LIST_SIZE })}` : "";
  return `${heading(ui("requests.title", lang))}\n\n${ui(total ? "requests.intro" : "requests.empty", lang)}${more}`;
}

function getRequestsKeyboard(lang, ctx) {
  const rows = getRequestsOf(ctx.userId)
    .slice(0, LIST_SIZE)
    .map((request) => [button(`${clip(titleOf(request, lang), 34)} | ${statusOf(request, lang)}`, `req_view_${request.kind}_${request.id}`)]);
  if (getMenuVisibility().request_service !== false) rows.push([button(ui("nav.request_service", lang), "start_quote", "primary")]);
  rows.push([button(ui("nav.support", lang), "view_support"), mainMenuButton(lang)]);
  return { inline_keyboard: rows };
}

/** Returns null when the request does not exist or belongs to someone else. */
function getRequestDetail(userId, kind, id, lang) {
  const request = findRequest(userId, kind, id);
  if (!request) return null;

  const facts = [
    `<b>${ui("requests.status", lang)}:</b> ${statusOf(request, lang)}`,
    `<b>${ui("support.reply_reference", lang)}:</b> <code>${escapeHTML(request.id)}</code>`,
    `<b>${ui("requests.date", lang)}:</b> ${escapeHTML(dateOf(request.createdAt))}`,
  ];
  const parts = [`${heading(titleOf(request, lang))}\n\n${card(facts.join("\n"))}`];
  parts.push(`${heading(ui("support.reply_original", lang))}\n${card(escapeHTML(clip(request.message, 700)))}`);

  const replies = request.replies.slice(-CONVERSATION_SIZE).map((reply) => {
    const sender = reply.from === "customer" ? ui("requests.you", lang) : "Ariiti Tech";
    return card(`<b>${sender}</b> | ${escapeHTML(dateOf(reply.sentAt))}\n${escapeHTML(clip(reply.text, 450))}`);
  });
  if (replies.length) parts.push(`${heading(ui("requests.conversation", lang))}\n${replies.join("\n")}`);

  return {
    text: parts.join("\n\n"),
    keyboard: {
      inline_keyboard: [
        [button(ui("requests.write", lang), `req_write_${kind}_${id}`, "primary")],
        [button(ui("nav.my_requests", lang), "view_requests"), mainMenuButton(lang)],
      ],
    },
  };
}

module.exports = { getRequestsText, getRequestsKeyboard, getRequestDetail };
