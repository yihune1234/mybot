const logger = require("../utils/logger");
const { escapeHTML } = require("../utils/helpers");
const { ui } = require("../services/i18nService");
const { getUserState, setUserState, startUserState, clearUserState } = require("../services/memoryService");
const { createLead } = require("../services/leadService");
const { createInquiry } = require("../services/inquiryService");
const { getServiceById } = require("../services/serviceCatalogService");
const { getProductById } = require("../services/productCatalogService");
const { notifyQuoteRequest, notifyInquiry } = require("../services/adminNotifier");
const {
  CORE_CATEGORIES,
  button,
  heading,
  mainMenuButton,
  getQuoteWizardStep1Text,
  getQuoteWizardKeyboard,
  safeEditOrSend,
} = require("../utils/uiComponents");
const {
  STATE_QUOTE_SERVICE,
  STATE_QUOTE_DESC,
  STATE_QUOTE_BUDGET,
  STATE_QUOTE_CONTACT,
  STATE_QUOTE_REVIEW,
  STATE_SUPPORT_MESSAGE,
  STATE_SUPPORT_REVIEW,
  INPUT_MIN_LENGTH,
  INPUT_MAX_LENGTH,
  SUBMISSIONS_PER_HOUR,
} = require("../utils/constants");

const FORM_STATES = [
  STATE_QUOTE_SERVICE,
  STATE_QUOTE_DESC,
  STATE_QUOTE_BUDGET,
  STATE_QUOTE_CONTACT,
  STATE_QUOTE_REVIEW,
  STATE_SUPPORT_MESSAGE,
  STATE_SUPPORT_REVIEW,
];

const SHORT_FIELD_MAX = 200;
const HOUR_MS = 60 * 60 * 1000;
const submissions = new Map();

function recentSubmissions(userId) {
  const recent = (submissions.get(userId) || []).filter((time) => Date.now() - time < HOUR_MS);
  if (recent.length) submissions.set(userId, recent);
  else submissions.delete(userId);
  return recent;
}

const show = (ctx, text, rows) =>
  safeEditOrSend(ctx.bot, ctx.chatId, ctx.messageId || null, text, { inline_keyboard: rows });
const cancelRow = (lang) => [button(ui("nav.cancel", lang), "form_cancel")];
const isForm = (state) => FORM_STATES.includes(state);

/** Returns true, after telling the user, when they have reached the hourly limit. */
async function isOverLimit(ctx) {
  if (recentSubmissions(ctx.userId).length < SUBMISSIONS_PER_HOUR) return false;
  clearUserState(ctx.userId);
  await show(ctx, ui("form.limit", ctx.lang), [[button(ui("nav.contact", ctx.lang), "view_contact"), mainMenuButton(ctx.lang)]]);
  return true;
}

// ----------------------------------------------------
// Service request
// ----------------------------------------------------
async function startQuote(ctx) {
  if (await isOverLimit(ctx)) return;
  startUserState(ctx.userId, STATE_QUOTE_SERVICE);
  await safeEditOrSend(ctx.bot, ctx.chatId, ctx.messageId || null, getQuoteWizardStep1Text(ctx.lang), getQuoteWizardKeyboard(ctx.lang));
}

const stepTitle = (step, lang) => heading(ui("quote.step", lang, { step }));

async function selectQuoteService(ctx, key) {
  if (await isOverLimit(ctx)) return;
  const service = getServiceById(key);
  const product = getProductById(key);
  const name = service?.name || product?.name || CORE_CATEGORIES[key];
  if (!name) {
    await startQuote(ctx);
    return;
  }
  startUserState(ctx.userId, STATE_QUOTE_DESC, {
    service: name,
    serviceId: service?.id || product?.id || null,
    quoteEstimate: service?.startingPrice || null,
  });
  await askDescription(ctx, name);
}

function askDescription(ctx, serviceName) {
  const text =
    `${stepTitle(2, ctx.lang)}\n\n` +
    `${ui("quote.selected", ctx.lang)}: <b>${escapeHTML(serviceName)}</b>\n\n${ui("quote.q2", ctx.lang)}`;
  return show(ctx, text, [cancelRow(ctx.lang)]);
}

function askBudget(ctx) {
  return show(ctx, `${stepTitle(3, ctx.lang)}\n\n${ui("quote.q3", ctx.lang)}`, [
    [button(ui("quote.q3_skip", ctx.lang), "quote_budget_skip")],
    cancelRow(ctx.lang),
  ]);
}

function askContact(ctx) {
  return show(ctx, `${stepTitle(4, ctx.lang)}\n\n${ui("quote.q4", ctx.lang)}`, [
    [button(ui("quote.use_telegram", ctx.lang), "quote_contact_chat")],
    cancelRow(ctx.lang),
  ]);
}

function reviewRows(lang) {
  return [
    [button(ui("nav.submit", lang), "form_submit")],
    [button(ui("nav.start_over", lang), "form_restart"), button(ui("nav.cancel", lang), "form_cancel")],
  ];
}

function showQuoteReview(ctx) {
  const { data } = getUserState(ctx.userId);
  const line = (label, value) => `<b>${ui(`quote.${label}`, ctx.lang)}:</b> ${escapeHTML(value)}`;
  const text = [
    ui("quote.review", ctx.lang),
    line("f_service", data.service),
    line("f_description", data.description),
    line("f_budget", data.budget),
    line("f_contact", data.contact),
  ].join("\n\n");
  return show(ctx, text, reviewRows(ctx.lang));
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
            projectDescription: data.description,
            budgetTimeline: data.budget,
            contactInfo: data.contact,
            quoteEstimate: data.quoteEstimate,
          })
        : createInquiry({ ...customer, type: data.type, message: data.message });
  } catch (err) {
    logger.error(`Form submission failed for user ${ctx.userId}: ${err.message}`);
    setUserState(ctx.userId, state, data);
    await show(ctx, ui("form.failed", ctx.lang), reviewRows(ctx.lang));
    return;
  }

  submissions.set(ctx.userId, [...recentSubmissions(ctx.userId), Date.now()]);
  const confirmation = record.leadId ? "quote.sent" : `support.sent_${record.type}`;
  await show(ctx, ui(confirmation, ctx.lang, { reference: record.leadId || record.id }), [[mainMenuButton(ctx.lang)]]);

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
const isFormCallback = (data) => /^(quote_|form_|support_)/.test(data) || data === "start_quote";

async function handleFormCallback(data, ctx) {
  const { state, data: formData } = getUserState(ctx.userId);

  if (data === "start_quote") return startQuote(ctx);
  if (data === "quote_cancel" || data === "form_cancel") return cancelForm(ctx);
  if (data.startsWith("quote_service_")) return selectQuoteService(ctx, data.slice("quote_service_".length));
  if (data === "support_question") return startSupportMessage(ctx, "question");
  if (data === "support_feedback") return startSupportMessage(ctx, "feedback");
  if (data === "form_submit") return submitForm(ctx);

  if (data === "form_restart") {
    if (!isForm(state)) return showExpired(ctx);
    return formData.type ? startSupportMessage(ctx, formData.type) : startQuote(ctx);
  }
  if (data === "quote_budget_skip" && state === STATE_QUOTE_BUDGET) {
    setUserState(ctx.userId, STATE_QUOTE_CONTACT, { budget: ui("quote.q3_skip", ctx.lang) });
    return askContact(ctx);
  }
  if (data === "quote_contact_chat" && state === STATE_QUOTE_CONTACT) {
    const contact = ctx.username ? `@${ctx.username}` : ui("quote.this_chat", ctx.lang);
    setUserState(ctx.userId, STATE_QUOTE_REVIEW, { contact });
    return showQuoteReview(ctx);
  }
  return showExpired(ctx);
}

/** Handles a message while a form is open. Returns false when no form is open. */
async function handleFormMessage(text, ctx) {
  const { state, data } = getUserState(ctx.userId);
  if (!isForm(state)) return false;

  const retry = (key, params) => show(ctx, ui(key, ctx.lang, params), [cancelRow(ctx.lang)]);
  if (state === STATE_QUOTE_REVIEW || state === STATE_SUPPORT_REVIEW) {
    await show(ctx, ui("form.use_buttons", ctx.lang), reviewRows(ctx.lang));
    return true;
  }
  if (!text) {
    await retry("form.text_only");
    return true;
  }

  const isLongField = state === STATE_QUOTE_DESC || state === STATE_SUPPORT_MESSAGE;
  const min = isLongField ? INPUT_MIN_LENGTH : 2;
  const max = isLongField ? INPUT_MAX_LENGTH : SHORT_FIELD_MAX;
  if (text.length < min) {
    await retry("form.too_short", { min });
    return true;
  }
  if (text.length > max) {
    await retry("form.too_long", { max });
    return true;
  }

  switch (state) {
    case STATE_QUOTE_SERVICE:
      setUserState(ctx.userId, STATE_QUOTE_DESC, { service: text });
      await askDescription(ctx, text);
      break;
    case STATE_QUOTE_DESC:
      setUserState(ctx.userId, STATE_QUOTE_BUDGET, { description: text });
      await askBudget(ctx);
      break;
    case STATE_QUOTE_BUDGET:
      setUserState(ctx.userId, STATE_QUOTE_CONTACT, { budget: text });
      await askContact(ctx);
      break;
    case STATE_QUOTE_CONTACT:
      if (!isValidContact(text)) {
        await show(ctx, ui("form.bad_contact", ctx.lang), [
          [button(ui("quote.use_telegram", ctx.lang), "quote_contact_chat")],
          cancelRow(ctx.lang),
        ]);
        break;
      }
      setUserState(ctx.userId, STATE_QUOTE_REVIEW, { contact: text });
      await showQuoteReview(ctx);
      break;
    case STATE_SUPPORT_MESSAGE:
      setUserState(ctx.userId, STATE_SUPPORT_REVIEW, { message: text });
      await show(ctx, `${ui(`support.review_${data.type}`, ctx.lang)}\n\n${escapeHTML(text)}`, reviewRows(ctx.lang));
      break;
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
