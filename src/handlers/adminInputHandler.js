const logger = require("../utils/logger");
const { escapeHTML, isHttpUrl } = require("../utils/helpers");
const { getUserState, setUserState, startUserState, clearUserState } = require("../services/memoryService");
const { hasPermission, getUserRole, isPrimaryAdmin } = require("../services/rbacService");
const { logAdminAction } = require("../services/actionLogService");
const { findUser } = require("../services/userService");
const config = require("../services/businessConfigService");
const { button, heading, inPairs, safeEditOrSend } = require("../utils/uiComponents");
const { CONTENT_TYPES, getProfileField, parseField, emptyValue, displayValue } = require("./adminContent");
const {
  STATE_ADMIN_ADD_ITEM,
  STATE_ADMIN_ADD_LINK,
  STATE_ADMIN_ADD_STAFF,
  STATE_ADMIN_EDIT_FIELD,
  STATE_ADMIN_EDIT_PROFILE,
  STATE_ADMIN_EDIT_WELCOME,
  STATE_ADMIN_REPLY,
  STATE_ADMIN_BROADCAST,
} = require("../utils/constants");

/**
 * Text that staff type while a form in the admin panel is open.
 * The permission is checked again for every message, because a role can change
 * while a form is open.
 */
const WELCOME_LANGUAGES = { en: "English", om: "Afaan Oromoo", am: "Amharic" };
const WELCOME_KEYS = { en: "english", om: "oromo", am: "amharic" };
const LINK_LISTS = { social: "social page", channel: "Telegram channel" };

const PERMISSIONS = {
  [STATE_ADMIN_ADD_ITEM]: (data) => CONTENT_TYPES[data.kind]?.permission,
  [STATE_ADMIN_EDIT_FIELD]: (data) => CONTENT_TYPES[data.kind]?.permission,
  [STATE_ADMIN_EDIT_PROFILE]: () => "manage_company",
  [STATE_ADMIN_ADD_LINK]: () => "manage_company",
  [STATE_ADMIN_EDIT_WELCOME]: () => "manage_content",
  [STATE_ADMIN_ADD_STAFF]: () => "manage_admins",
  [STATE_ADMIN_REPLY]: () => "manage_inquiries",
  [STATE_ADMIN_BROADCAST]: () => "broadcast",
};

const isAdminState = (state) => !!PERMISSIONS[state];
const show = (ctx, text, rows) => safeEditOrSend(ctx.bot, ctx.chatId, ctx.messageId || null, text, { inline_keyboard: rows });
const cancelButton = () => button("Cancel", "admin_cancel");

/** The panel and the forms use each other, so the panel is loaded when needed. */
const panel = () => require("./businessAdminHandler");
const inbox = () => require("./adminInbox");

// ----------------------------------------------------
// Questions
// ----------------------------------------------------
function askField(ctx, title, field, { current, step, error } = {}) {
  const lines = [heading(title)];
  if (step) lines.push(step);
  if (error) lines.push(`<b>${escapeHTML(error)}</b>`);
  if (current !== undefined) lines.push(`Current value:\n${escapeHTML(displayValue(field, current))}`);

  let request = `Please ${field.type === "choice" ? "select" : "send"}: <b>${escapeHTML(field.label)}</b>`;
  if (field.type === "lines") request += "\nWrite one entry per line.";
  if (field.hint) request += `\n${escapeHTML(field.hint)}`;
  lines.push(request);

  const rows = field.type === "choice" ? inPairs(field.choices.map((choice, i) => button(choice, `admin_choice_${i}`))) : [];
  const actions = [cancelButton()];
  if (field.optional) actions.unshift(button(current === undefined ? "Skip" : "Leave Empty", "admin_skip"));
  rows.push(actions);
  return show(ctx, lines.join("\n\n"), rows);
}

function askNewItem(ctx, kind, step, error) {
  const type = CONTENT_TYPES[kind];
  return askField(ctx, `New ${type.singular}`, type.fields[step], {
    step: `Step ${step + 1} of ${type.fields.length}`,
    error,
  });
}

function startNewItem(ctx, kind) {
  startUserState(ctx.userId, STATE_ADMIN_ADD_ITEM, { kind, step: 0, values: {} });
  return askNewItem(ctx, kind, 0);
}

function startFieldEdit(ctx, kind, id, key) {
  const type = CONTENT_TYPES[kind];
  const item = type.find(id);
  const field = type.fields.find((f) => f.key === key);
  if (!item || !field) return panel().showContentList(ctx, kind);
  startUserState(ctx.userId, STATE_ADMIN_EDIT_FIELD, { kind, id, field: key });
  return askField(ctx, `Edit ${type.singular}: ${item.name || item.title}`, field, { current: item[key] ?? "" });
}

function startProfileEdit(ctx, key) {
  const field = getProfileField(key);
  if (!field) return panel().showProfile(ctx);
  startUserState(ctx.userId, STATE_ADMIN_EDIT_PROFILE, { field: key });
  return askField(ctx, "Company information", field, { current: config.getConfig().company[key] ?? "" });
}

function startWelcomeEdit(ctx, code) {
  startUserState(ctx.userId, STATE_ADMIN_EDIT_WELCOME, { code });
  return show(
    ctx,
    `${heading(`Welcome message (${WELCOME_LANGUAGES[code]})`)}\n\nCurrent message:\n\n${escapeHTML(
      config.getWelcomeMessage(WELCOME_KEYS[code])
    )}\n\nPlease send the new message. Write *bold* or _italic_ to format words, and {{name}} for the customer's first name.`,
    [[cancelButton()]]
  );
}

function startLinkAdd(ctx, list) {
  startUserState(ctx.userId, STATE_ADMIN_ADD_LINK, { list });
  return show(
    ctx,
    `${heading(`Add a ${LINK_LISTS[list]}`)}\n\nPlease send the name on the first line and the link on the second line. An existing link with the same name is replaced.\n\nExample:\nLinkedIn\nhttps://www.linkedin.com/company/example`,
    [[cancelButton()]]
  );
}

function startStaffAdd(ctx) {
  startUserState(ctx.userId, STATE_ADMIN_ADD_STAFF);
  return show(
    ctx,
    `${heading("Add a staff member")}\n\nPlease send the person's numeric Telegram user ID, or the @username of someone who has already used this bot.`,
    [[cancelButton()]]
  );
}

function startBroadcast(ctx) {
  startUserState(ctx.userId, STATE_ADMIN_BROADCAST);
  return show(
    ctx,
    `${heading("Send a message to all users")}\n\nPlease send the text. You will see a preview before anything is sent.\n\nWrite *bold* or _italic_ to format words.`,
    [[cancelButton()]]
  );
}

// ----------------------------------------------------
// Answers
// ----------------------------------------------------
async function saveNewItemField(ctx, data, value) {
  const type = CONTENT_TYPES[data.kind];
  const values = { ...data.values, [type.fields[data.step].key]: value };
  const step = data.step + 1;
  if (step < type.fields.length) {
    setUserState(ctx.userId, STATE_ADMIN_ADD_ITEM, { step, values });
    return askNewItem(ctx, data.kind, step);
  }
  clearUserState(ctx.userId);
  const item = type.add(values);
  logAdminAction(ctx.userId, `Added ${type.singular} "${item.name || item.title}" as hidden`);
  return panel().showContentDetail(ctx, data.kind, item.id, "Saved. It stays hidden from customers until you publish it.");
}

function saveItemField(ctx, data, value) {
  const type = CONTENT_TYPES[data.kind];
  clearUserState(ctx.userId);
  const item = type.update(data.id, { [data.field]: value });
  if (!item) return panel().showContentList(ctx, data.kind);
  logAdminAction(ctx.userId, `Changed ${data.field} of ${type.singular} "${item.name || item.title}"`);
  return panel().showContentDetail(ctx, data.kind, data.id, "Saved.");
}

async function saveProfileField(ctx, data, value) {
  clearUserState(ctx.userId);
  await config.updateCompanyProfile({ [data.field]: value });
  logAdminAction(ctx.userId, `Changed company information: ${data.field}`);
  return panel().showProfile(ctx, `${getProfileField(data.field).label} was saved.`);
}

/** One entry for each form that asks for a single described field. */
const FIELD_FORMS = {
  [STATE_ADMIN_ADD_ITEM]: {
    field: (data) => CONTENT_TYPES[data.kind].fields[data.step],
    save: saveNewItemField,
    retry: (ctx, data, error) => askNewItem(ctx, data.kind, data.step, error),
  },
  [STATE_ADMIN_EDIT_FIELD]: {
    field: (data) => CONTENT_TYPES[data.kind].fields.find((field) => field.key === data.field),
    save: saveItemField,
  },
  [STATE_ADMIN_EDIT_PROFILE]: { field: (data) => getProfileField(data.field), save: saveProfileField },
};

function retryField(ctx, form, data, field, error) {
  return form.retry ? form.retry(ctx, data, error) : askField(ctx, "Please try again", field, { error, current: "" });
}

/** "Skip" / "Leave Empty" and the choice buttons under a question. */
async function handleFieldButton(ctx, choiceIndex = null) {
  const { state, data } = getUserState(ctx.userId);
  const form = FIELD_FORMS[state];
  const field = form?.field(data);
  if (!field || !hasPermission(ctx.userId, PERMISSIONS[state](data))) return panel().showAdminPanel(ctx);

  if (choiceIndex === null) {
    if (!field.optional) return retryField(ctx, form, data, field, "This field cannot be empty.");
    return form.save(ctx, data, emptyValue(field));
  }
  const choice = field.type === "choice" ? field.choices[choiceIndex] : undefined;
  if (choice === undefined) return retryField(ctx, form, data, field, "That option belongs to an earlier question.");
  return form.save(ctx, data, choice);
}

const inputHandlers = {
  [STATE_ADMIN_EDIT_WELCOME](text, ctx, data) {
    if (text.length > 1500) return show(ctx, "The welcome message can have up to 1500 characters.", [[cancelButton()]]);
    clearUserState(ctx.userId);
    config.updateWelcomeMessage(WELCOME_KEYS[data.code], text);
    logAdminAction(ctx.userId, `Changed the ${WELCOME_LANGUAGES[data.code]} welcome message`);
    return panel().showWelcome(ctx, `The ${WELCOME_LANGUAGES[data.code]} welcome message was saved.`);
  },

  [STATE_ADMIN_ADD_LINK](text, ctx, data) {
    const [name = "", url = ""] = text.split("\n").map((line) => line.trim()).filter(Boolean);
    if (!name || name.length > 50 || !isHttpUrl(url)) {
      return show(ctx, "Please send a name on the first line and a full link, starting with https://, on the second line.", [[cancelButton()]]);
    }
    clearUserState(ctx.userId);
    if (data.list === "social") config.addSocialLink(name, url);
    else config.addChannelLink(name, url);
    logAdminAction(ctx.userId, `Saved the link "${name}"`);
    return panel().showLinks(ctx, `The link "${name}" was saved.`);
  },

  [STATE_ADMIN_ADD_STAFF](text, ctx) {
    const isId = /^\d{5,15}$/.test(text);
    const id = isId ? Number(text) : findUser(text.replace(/^@/, ""))?.id;
    if (!id) {
      return show(ctx, "That person was not found. Send a numeric user ID, or ask them to start this bot first.", [[cancelButton()]]);
    }
    if (isPrimaryAdmin(id)) return show(ctx, "That account is already the primary administrator.", [[cancelButton()]]);
    clearUserState(ctx.userId);
    return panel().showStaffMember(ctx, id, getUserRole(id));
  },

  [STATE_ADMIN_REPLY](text, ctx) {
    if (text.length > 2500) return show(ctx, "A reply can have up to 2500 characters.", [[cancelButton()]]);
    setUserState(ctx.userId, STATE_ADMIN_REPLY, { text });
    return inbox().showReplyPreview(ctx);
  },

  [STATE_ADMIN_BROADCAST](text, ctx) {
    if (text.length > 3000) return show(ctx, "A message to all users can have up to 3000 characters.", [[cancelButton()]]);
    setUserState(ctx.userId, STATE_ADMIN_BROADCAST, { text });
    return panel().showBroadcastPreview(ctx);
  },
};

async function handleAdminInput(text, ctx) {
  const { state, data } = getUserState(ctx.userId);
  if (!isAdminState(state)) return false;

  if (!hasPermission(ctx.userId, PERMISSIONS[state](data))) {
    logger.warn(`User ${ctx.userId} no longer has permission for ${state}.`);
    clearUserState(ctx.userId);
    await show(ctx, "You no longer have access to this section.", [[button("Main Menu", "main_menu")]]);
    return true;
  }
  if (!text) {
    await show(ctx, "Please answer with a text message.", [[cancelButton()]]);
    return true;
  }

  const form = FIELD_FORMS[state];
  if (!form) {
    await inputHandlers[state](text, ctx, data);
    return true;
  }
  const field = form.field(data);
  const { value, error } = parseField(field, text);
  if (error) await retryField(ctx, form, data, field, error);
  else await form.save(ctx, data, value);
  return true;
}

module.exports = {
  WELCOME_LANGUAGES,
  WELCOME_KEYS,
  isAdminState,
  handleAdminInput,
  handleFieldButton,
  startNewItem,
  startFieldEdit,
  startProfileEdit,
  startWelcomeEdit,
  startLinkAdd,
  startStaffAdd,
  startBroadcast,
};
