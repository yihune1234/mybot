const logger = require("../utils/logger");
const { escapeHTML } = require("../utils/helpers");
const { ui } = require("../services/i18nService");
const { getUserState, setUserState, startUserState, clearUserState } = require("../services/memoryService");
const { BUSINESS_TYPES } = require("../config/companyDefaults");
const { createLead } = require("../services/leadService");
const { findRequest, addCustomerMessage } = require("../services/customerRequestService");
const { createInquiry } = require("../services/inquiryService");
const { getServiceById } = require("../services/serviceCatalogService");
const { getProductById } = require("../services/productCatalogService");
const { notifyQuoteRequest, notifyInquiry, notifyCustomerMessage } = require("../services/adminNotifier");
const {
  CORE_CATEGORIES,
  button,
  heading,
  mainMenuButton,
  card,
  inPairs,
  getBannerUrl,
  safeEditOrSend,
} = require("../utils/uiComponents");
const {
  STATE_QUOTE_SERVICE,
  STATE_QUOTE_BUSINESS,
  STATE_QUOTE_DESC,
  STATE_QUOTE_BUDGET,
  STATE_QUOTE_CONTACT,
  STATE_QUOTE_REVIEW,
  STATE_SUPPORT_MESSAGE,
  STATE_SUPPORT_REVIEW,
  STATE_REQUEST_MESSAGE,
  FOLLOW_UPS_PER_HOUR,
  INPUT_MIN_LENGTH,
  INPUT_MAX_LENGTH,
  SUBMISSIONS_PER_HOUR,
} = require("../utils/constants");

const SHORT_FIELD_MAX = 200;
const HOUR_MS = 60 * 60 * 1000;
const submissions = new Map();
const followUps = new Map();

function recentTimes(log, userId) {
  const recent = (log.get(userId) || []).filter((time) => Date.now() - time < HOUR_MS);
  if (recent.length) log.set(userId, recent);
  else log.delete(userId);
  return recent;
}

const show = (ctx, text, rows, banner = null) =>
  safeEditOrSend(ctx.bot, ctx.chatId, ctx.messageId || null, text, { inline_keyboard: rows }, getBannerUrl(banner, ctx.lang));
const cancelRow = (lang) => [button(ui("nav.cancel", lang), "form_cancel")];
const isForm = (state) => QUOTE_STATES.includes(state) || [STATE_SUPPORT_MESSAGE, STATE_SUPPORT_REVIEW, STATE_REQUEST_MESSAGE].includes(state);

/** Returns true, after telling the user, when they have reached the hourly limit. */
async function isOverLimit(ctx, log = submissions, limit = SUBMISSIONS_PER_HOUR) {
  if (recentTimes(log, ctx.userId).length < limit) return false;
  clearUserState(ctx.userId);
  await show(ctx, ui("form.limit", ctx.lang), [[button(ui("nav.contact", ctx.lang), "view_contact"), mainMenuButton(ctx.lang)]]);
  return true;
}

// ----------------------------------------------------
// Service request
// ----------------------------------------------------
const TIMELINES = { now: "quote.time_now", quarter: "quote.time_quarter", later: "quote.time_later", undecided: "quote.q3_skip" };

/**
 * The questions in order. The form always asks the first one without an answer,
 * so a question can be prefilled, or cleared again to correct one answer.
 */
const QUOTE_STEPS = [
  {
    field: "service",
    state: STATE_QUOTE_SERVICE,
    question: "quote.q1",
    label: "quote.f_service",
    options: (lang) => Object.keys(CORE_CATEGORIES).map((key) => button(ui(`category.${key}`, lang), `quote_service_${key}`)),
  },
  {
    field: "business",
    state: STATE_QUOTE_BUSINESS,
    question: "quote.q_business",
    label: "quote.f_business",
    options: (lang) => Object.keys(BUSINESS_TYPES).map((type) => button(ui(`business.${type}`, lang), `quote_business_${type}`)),
  },
  { field: "description", state: STATE_QUOTE_DESC, question: "quote.q2", label: "quote.f_description", isLong: true },
  {
    field: "budget",
    state: STATE_QUOTE_BUDGET,
    question: "quote.q3",
    label: "quote.f_budget",
    options: (lang) => Object.entries(TIMELINES).map(([key, label]) => button(ui(label, lang), `quote_time_${key}`)),
  },
  {
    field: "contact",
    state: STATE_QUOTE_CONTACT,
    question: "quote.q4",
    label: "quote.f_contact",
    options: (lang) => [button(ui("quote.use_telegram", lang), "quote_contact_chat")],
  },
];
const QUOTE_STATES = [...QUOTE_STEPS.map((step) => step.state), STATE_QUOTE_REVIEW];

/** Long labels get a row of their own, because phones cut them off in pairs. */
const optionRows = (buttons) => (buttons.some((option) => option.text.length > 20) ? buttons.map((option) => [option]) : inPairs(buttons));

function askStep(ctx, step) {
  const { lang } = ctx;
  const { data } = getUserState(ctx.userId);
  const number = QUOTE_STEPS.indexOf(step) + 1;
  const total = QUOTE_STEPS.length;
  const progress = `${"●".repeat(number)}${"○".repeat(total - number)}  ${ui("quote.progress", lang, { step: number, total })}`;
  const chosen = data.service && number > 1 ? card(`${ui("quote.selected", lang)}: <b>${escapeHTML(data.service)}</b>`) : "";
  const text = [`${heading(ui("quote.step", lang))}\n${progress}`, chosen, ui(step.question, lang)].filter(Boolean).join("\n\n");
  const rows = [...optionRows(step.options ? step.options(lang) : []), cancelRow(lang)];
  return show(ctx, text, rows, number === 1 ? "quote" : null);
}

/** Save answers, then ask the next open question or show the review. */
function continueQuote(ctx, answers = {}) {
  const data = { ...getUserState(ctx.userId).data, ...answers };
  const next = QUOTE_STEPS.find((step) => !data[step.field]);
  setUserState(ctx.userId, next ? next.state : STATE_QUOTE_REVIEW, data);
  return next ? askStep(ctx, next) : showQuoteReview(ctx);
}

async function startQuote(ctx, answers = {}) {
  if (await isOverLimit(ctx)) return;
  startUserState(ctx.userId, STATE_QUOTE_SERVICE);
  await continueQuote(ctx, answers);
}

async function selectQuoteService(ctx, key) {
  const service = getServiceById(key);
  const product = getProductById(key);
  const name = service?.name || product?.name || (Object.hasOwn(CORE_CATEGORIES, key) && CORE_CATEGORIES[key]);
  if (!name) return startQuote(ctx);
  const answers = {
    service: name,
    serviceId: service?.id || product?.id || null,
    quoteEstimate: service?.startingPrice || null,
  };
  // Inside the form this answers the first question. On a service page it opens a new form.
  if (getUserState(ctx.userId).state === STATE_QUOTE_SERVICE) return continueQuote(ctx, answers);
  return startQuote(ctx, answers);
}

function selectBusinessType(ctx, type) {
  if (!Object.hasOwn(BUSINESS_TYPES, type)) return startQuote(ctx);
  const answers = { business: ui(`business.${type}`, ctx.lang) };
  if (getUserState(ctx.userId).state === STATE_QUOTE_BUSINESS) return continueQuote(ctx, answers);
  return startQuote(ctx, answers);
}

function editQuoteAnswer(ctx, field) {
  const step = QUOTE_STEPS.find((candidate) => candidate.field === field);
  if (!step || getUserState(ctx.userId).state !== STATE_QUOTE_REVIEW) return showExpired(ctx);
  const cleared = field === "service" ? { service: null, serviceId: null, quoteEstimate: null } : { [field]: null };
  return continueQuote(ctx, cleared);
}

function reviewRows(lang, isQuote = false) {
  const edits = isQuote ? QUOTE_STEPS.map((step) => button(ui(step.label, lang), `quote_edit_${step.field}`)) : [];
  return [
    [button(ui("nav.submit", lang), "form_submit", "success")],
    ...optionRows(edits),
    [button(ui("nav.start_over", lang), "form_restart"), button(ui("nav.cancel", lang), "form_cancel")],
  ];
}

function showQuoteReview(ctx) {
  const { data } = getUserState(ctx.userId);
  const answers = QUOTE_STEPS.map((step) => `<b>${ui(step.label, ctx.lang)}</b>\n${escapeHTML(data[step.field])}`).join("\n\n");
  const text = `${heading(ui("quote.step", ctx.lang))}\n\n${ui("quote.review", ctx.lang)}\n\n${card(answers)}\n\n${ui("quote.edit_hint", ctx.lang)}`;
  return show(ctx, text, reviewRows(ctx.lang, true));
}

/** Accepts a phone number, an email address or a Telegram username. */
function isValidContact(text) {
  const value = text.trim();
  const digits = value.replace(/\D/g, "");
  const isPhone = /^\+?[\d\s().-]+$/.test(value) && digits.length >= 7 && digits.length <= 15;
  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
  const isTelegram = /^(@|(https?:\/\/)?t\.me\/)[A-Za-z][A-Za-z0-9_]{3,31}$/.test(value);
  return isPhone || isEmail || isTelegram;
}

// ----------------------------------------------------
// Question and feedback
// ----------------------------------------------------
async function startSupportMessage(ctx, type) {
  if (await isOverLimit(ctx)) return;
  startUserState(ctx.userId, STATE_SUPPORT_MESSAGE, { type });
  const title = heading(ui(type === "feedback" ? "support.feedback" : "support.ask", ctx.lang));
  await show(ctx, `${title}\n\n${ui(`support.${type}_prompt`, ctx.lang)}`, [cancelRow(ctx.lang)]);
}

// ----------------------------------------------------
// Further messages about an existing request
// ----------------------------------------------------
const requestRows = (request, lang) => [
  [button(ui("requests.open", lang), `req_view_${request.kind}_${request.id}`), button(ui("nav.my_requests", lang), "view_requests")],
  [mainMenuButton(lang)],
];

async function startRequestMessage(ctx, kind, id) {
  const request = findRequest(ctx.userId, kind, id);
  if (!request) return show(ctx, ui("requests.not_found", ctx.lang), [[button(ui("nav.my_requests", ctx.lang), "view_requests"), mainMenuButton(ctx.lang)]]);
  if (await isOverLimit(ctx, followUps, FOLLOW_UPS_PER_HOUR)) return;
  startUserState(ctx.userId, STATE_REQUEST_MESSAGE, { kind, id });
  // A new message, so our reply stays readable above it.
  return show(
    { ...ctx, messageId: null },
    `${heading(ui("requests.write", ctx.lang))}\n${ui("support.reply_reference", ctx.lang)}: <code>${escapeHTML(id)}</code>\n\n${ui("requests.write_prompt", ctx.lang)}`,
    [cancelRow(ctx.lang)]
  );
}

async function sendRequestMessage(ctx, { kind, id }, text) {
  clearUserState(ctx.userId);
  const request = addCustomerMessage(ctx.userId, kind, id, text);
  if (!request) return show(ctx, ui("form.failed", ctx.lang), [[button(ui("nav.contact", ctx.lang), "view_contact"), mainMenuButton(ctx.lang)]]);
  followUps.set(ctx.userId, [...recentTimes(followUps, ctx.userId), Date.now()]);
  await show(ctx, ui("requests.write_sent", ctx.lang), requestRows(request, ctx.lang));
  notifyCustomerMessage(request, text).catch((err) => logger.error(`Could not notify staff: ${err.message}`));
}

// ----------------------------------------------------
// Submitting
// ----------------------------------------------------
async function submitForm(ctx) {
  const { state, data } = getUserState(ctx.userId);
  if (state !== STATE_QUOTE_REVIEW && state !== STATE_SUPPORT_REVIEW) return showExpired(ctx);
  if (await isOverLimit(ctx)) return;

  const customer = {
    telegramId: ctx.userId,
    customerName: ctx.firstName,
    username: ctx.username || null,
    lang: ctx.lang,
  };
  // Clear first, so a second tap on Submit cannot send the form twice.
  clearUserState(ctx.userId);

  let record;
  try {
    record =
      state === STATE_QUOTE_REVIEW
        ? await createLead({
            ...customer,
            serviceType: data.service,
            serviceId: data.serviceId,
            businessType: data.business,
            projectDescription: data.description,
            budgetTimeline: data.budget,
            contactInfo: data.contact,
            quoteEstimate: data.quoteEstimate,
          })
        : createInquiry({ ...customer, type: data.type, message: data.message });
  } catch (err) {
    logger.error(`Form submission failed for user ${ctx.userId}: ${err.message}`);
    setUserState(ctx.userId, state, data);
    await show(ctx, ui("form.failed", ctx.lang), reviewRows(ctx.lang, state === STATE_QUOTE_REVIEW));
    return;
  }

  submissions.set(ctx.userId, [...recentTimes(submissions, ctx.userId), Date.now()]);
  const confirmation = record.leadId ? "quote.sent" : `support.sent_${record.type}`;
  await show(ctx, ui(confirmation, ctx.lang, { reference: record.leadId || record.id }), [
    [button(ui("nav.my_requests", ctx.lang), "view_requests"), mainMenuButton(ctx.lang)],
  ]);

  const notify = record.leadId ? notifyQuoteRequest(record) : notifyInquiry(record);
  notify.catch((err) => logger.error(`Could not notify staff: ${err.message}`));
}

async function cancelForm(ctx) {
  clearUserState(ctx.userId);
  await show(ctx, ui("form.cancelled", ctx.lang), [[button(ui("nav.support", ctx.lang), "view_support"), mainMenuButton(ctx.lang)]]);
}

function showExpired(ctx) {
  return show(ctx, ui("form.expired", ctx.lang), [[mainMenuButton(ctx.lang)]]);
}

// ----------------------------------------------------
// Entry points
// ----------------------------------------------------
const isFormCallback = (data) => /^(quote_|form_|support_|req_write_)/.test(data) || data === "start_quote";

async function handleFormCallback(data, ctx) {
  const { state, data: formData } = getUserState(ctx.userId);

  if (data === "start_quote") return startQuote(ctx);
  if (data === "quote_cancel" || data === "form_cancel") return cancelForm(ctx);
  if (data.startsWith("quote_service_")) return selectQuoteService(ctx, data.slice("quote_service_".length));
  if (data.startsWith("quote_business_")) return selectBusinessType(ctx, data.slice("quote_business_".length));
  if (data.startsWith("quote_edit_")) return editQuoteAnswer(ctx, data.slice("quote_edit_".length));
  const write = data.match(/^req_write_(lead|inq)_(.+)$/);
  if (write) return startRequestMessage(ctx, write[1], write[2]);
  if (data === "support_question") return startSupportMessage(ctx, "question");
  if (data === "support_feedback") return startSupportMessage(ctx, "feedback");
  if (data === "form_submit") return submitForm(ctx);

  if (data === "form_restart") {
    if (!isForm(state)) return showExpired(ctx);
    return formData.type ? startSupportMessage(ctx, formData.type) : startQuote(ctx);
  }
  // "quote_budget_skip" is on messages from earlier versions.
  const timeline = data === "quote_budget_skip" ? "undecided" : data.startsWith("quote_time_") && data.slice("quote_time_".length);
  if (timeline && Object.hasOwn(TIMELINES, timeline) && state === STATE_QUOTE_BUDGET) {
    return continueQuote(ctx, { budget: ui(TIMELINES[timeline], ctx.lang) });
  }
  if (data === "quote_contact_chat" && state === STATE_QUOTE_CONTACT) {
    return continueQuote(ctx, { contact: ctx.username ? `@${ctx.username}` : ui("quote.this_chat", ctx.lang) });
  }
  return showExpired(ctx);
}

/** Handles a message while a form is open. Returns false when no form is open. */
async function handleFormMessage(text, ctx) {
  const { state, data } = getUserState(ctx.userId);
  if (!isForm(state)) return false;

  const retry = (key, params) => show(ctx, ui(key, ctx.lang, params), [cancelRow(ctx.lang)]);
  if (state === STATE_QUOTE_REVIEW || state === STATE_SUPPORT_REVIEW) {
    await show(ctx, ui("form.use_buttons", ctx.lang), reviewRows(ctx.lang, state === STATE_QUOTE_REVIEW));
    return true;
  }
  if (!text) {
    await retry("form.text_only");
    return true;
  }

  const step = QUOTE_STEPS.find((candidate) => candidate.state === state);
  const isLongField = step ? !!step.isLong : state === STATE_SUPPORT_MESSAGE || state === STATE_REQUEST_MESSAGE;
  // A follow-up may be as short as "OK".
  const min = isLongField && state !== STATE_REQUEST_MESSAGE ? INPUT_MIN_LENGTH : 2;
  const max = isLongField ? INPUT_MAX_LENGTH : SHORT_FIELD_MAX;
  if (text.length < min) {
    await retry("form.too_short", { min });
    return true;
  }
  if (text.length > max) {
    await retry("form.too_long", { max });
    return true;
  }

  if (state === STATE_REQUEST_MESSAGE) {
    await sendRequestMessage(ctx, data, text);
  } else if (state === STATE_SUPPORT_MESSAGE) {
    setUserState(ctx.userId, STATE_SUPPORT_REVIEW, { message: text });
    await show(ctx, `${ui(`support.review_${data.type}`, ctx.lang)}\n\n${card(escapeHTML(text))}`, reviewRows(ctx.lang));
  } else if (step.field === "contact" && !isValidContact(text)) {
    await show(ctx, ui("form.bad_contact", ctx.lang), [...optionRows(step.options(ctx.lang)), cancelRow(ctx.lang)]);
  } else {
    await continueQuote(ctx, { [step.field]: text });
  }
  return true;
}

module.exports = {
  isFormCallback,
  handleFormCallback,
  handleFormMessage,
  startQuote,
  cancelForm,
  isForm,
  isValidContact,
};
