/**
 * Shared test setup. Load this before any bot module: it points storage at a
 * temporary folder and removes live settings, so tests never touch real data.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "ariiti-test-"));
process.env.DATA_DIR = DATA_DIR;
for (const name of ["MONGO_URI", "GEMINI_API_KEY", "GOOGLE_API_KEY", "WEATHER_API_KEY"]) delete process.env[name];
// Tests use a known admin ID through the environment variable, never a value hardcoded in source.
process.env.ADMIN_CHAT_ID = "7458921957";
process.on("exit", () => fs.rmSync(DATA_DIR, { recursive: true, force: true }));

const ALLOWED_TAGS = ["b", "i", "code", "pre", "blockquote"];
const BUTTON_STYLES = ["primary", "success", "danger"];

/** Applies the Telegram rules that make a message fail: tags, entities, length and buttons. */
function validateMessage(text, options = {}) {
  assert.ok(typeof text === "string" && text.trim(), "A message must have text");
  let visible = text;
  if (options.parse_mode) {
    assert.strictEqual(options.parse_mode, "HTML", "Messages use HTML formatting");
    const open = [];
    for (const [, closing, tag] of text.matchAll(/<(\/?)([^>]*)>/g)) {
      assert.ok(ALLOWED_TAGS.includes(tag), `Tag <${tag}> is not allowed in: ${text}`);
      if (closing) assert.strictEqual(open.pop(), tag, `Tags are not balanced in: ${text}`);
      else {
        assert.ok(tag !== "blockquote" || !open.includes("blockquote"), `Telegram does not allow a quote inside a quote: ${text}`);
        open.push(tag);
      }
    }
    assert.strictEqual(open.length, 0, `A tag is not closed in: ${text}`);
    visible = text.replace(/<[^>]*>/g, "");
    assert.ok(!/[<>]/.test(visible), `Unescaped < or > in: ${text}`);
    assert.ok(!/&(?!amp;|lt;|gt;)/.test(visible), `Unescaped & in: ${text}`);
  }
  assert.ok(visible.length <= 4096, `The message has ${visible.length} characters`);
  assert.ok(!/undefined|\[object Object\]|NaN/.test(visible), `A value is missing in: ${text}`);
  assert.ok(!/\{\{\w+\}\}/.test(visible.replace(/\{\{name\}\}/g, "")), `A placeholder is not filled in: ${text}`);
  assert.ok(!/\bui\.\w+/.test(visible), `A translation is missing in: ${text}`);

  for (const button of (options.reply_markup?.inline_keyboard || []).flat()) {
    assert.ok(button.text?.trim(), "A button must have text");
    if ("style" in button) assert.ok(BUTTON_STYLES.includes(button.style), `Bad button style: ${button.style}`);
    assert.ok(!/^ui\./.test(button.text), `Button text is not translated: ${button.text}`);
    if (button.url) assert.ok(new URL(button.url).protocol.startsWith("http"), `Bad link: ${button.url}`);
    else assert.ok(Buffer.byteLength(button.callback_data) <= 64, `Button data is too long: ${button.callback_data}`);
  }
}

/** Stands in for the Telegram library and records everything the bot sends. */
function createFakeBot() {
  let nextId = 1000;
  const bot = {
    sent: [],
    answers: [],
    failFor: new Set(),
    sendMessage: async (chatId, text, options = {}) => {
      validateMessage(text, options);
      if (bot.failFor.has(Number(chatId))) throw new Error("ETELEGRAM: 403 Forbidden: bot was blocked by the user");
      const message = { message_id: nextId++, chat: { id: chatId } };
      bot.sent.push({ type: "send", chatId: Number(chatId), text, options });
      return message;
    },
    editMessageText: async (text, options = {}) => {
      validateMessage(text, options);
      bot.sent.push({ type: "edit", chatId: Number(options.chat_id), text, options });
      return true;
    },
    answerCallbackQuery: async (id, options = {}) => {
      if (options.text) assert.ok(options.text.length <= 200, `Alert is too long: ${options.text}`);
      bot.answers.push({ id, ...options });
      return true;
    },
    documents: [],
    sendDocument: async (chatId, content, options, file) => {
      assert.ok(Buffer.isBuffer(content) && file.filename);
      bot.documents.push({ chatId: Number(chatId), content, options, file });
      return { message_id: nextId++ };
    },
    sendChatAction: async () => true,
    setMyCommands: async () => true,
    deleteMyCommands: async () => true,
    getFileLink: async () => { throw new Error("no network in tests"); },
    downloadFile: async () => { throw new Error("no network in tests"); },
  };
  return bot;
}

const buttonsOf = (message) => (message?.options.reply_markup?.inline_keyboard || []).flat();
const actionsOf = (message) => buttonsOf(message).map((button) => button.callback_data).filter(Boolean);

module.exports = { DATA_DIR, createFakeBot, validateMessage, buttonsOf, actionsOf };
