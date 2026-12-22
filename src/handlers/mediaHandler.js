const axios = require("axios");
const logger = require("../utils/logger");
const { ui } = require("../services/i18nService");
const { startUserState, clearUserState } = require("../services/memoryService");
const { verifyMediaBuffer, MAX_FILE_SIZE_BYTES } = require("../services/verifyService");
const { button, mainMenuButton, sendScreen, safeEditOrSend } = require("../utils/uiComponents");
const { STATE_VERIFY_MEDIA } = require("../utils/constants");

const cancelKeyboard = (lang) => ({ inline_keyboard: [[button(ui("nav.cancel", lang), "form_cancel")]] });

function getMediaFile(msg) {
  if (!msg) return null;
  if (Array.isArray(msg.photo) && msg.photo.length) {
    const photo = msg.photo[msg.photo.length - 1];
    return { id: photo.file_id, size: photo.file_size || 0, name: "photo.jpg", mimeType: "image/jpeg", isDocument: false };
  }
  if (msg.document) {
    const doc = msg.document;
    return {
      id: doc.file_id,
      size: doc.file_size || 0,
      name: doc.file_name || "file",
      mimeType: doc.mime_type || "application/octet-stream",
      isDocument: true,
    };
  }
  return null;
}

async function promptForMedia(ctx) {
  startUserState(ctx.userId, STATE_VERIFY_MEDIA);
  await safeEditOrSend(ctx.bot, ctx.chatId, ctx.messageId || null, ui("verify.prompt", ctx.lang), cancelKeyboard(ctx.lang));
}

async function checkMedia(msg, ctx) {
  const { bot, chatId, lang } = ctx;
  const file = getMediaFile(msg);
  if (!file) return sendScreen(bot, chatId, ui("verify.send_media", lang), cancelKeyboard(lang));
  if (msg.media_group_id) return sendScreen(bot, chatId, ui("verify.one_file", lang), cancelKeyboard(lang));
  if (file.size > MAX_FILE_SIZE_BYTES) return sendScreen(bot, chatId, ui("verify.oversized", lang), cancelKeyboard(lang));

  const keyboard = {
    inline_keyboard: [[button(ui("verify.another", lang), "verify_media_prompt"), mainMenuButton(lang)]],
  };
  const status = await bot.sendMessage(chatId, ui("verify.analyzing", lang)).catch(() => null);
  try {
    const link = await bot.getFileLink(file.id);
    const response = await axios.get(link, {
      responseType: "arraybuffer",
      timeout: 30000,
      maxContentLength: MAX_FILE_SIZE_BYTES,
    });
    const result = await verifyMediaBuffer(Buffer.from(response.data), {
      fileName: file.name,
      mimeType: file.mimeType,
      isDocument: file.isDocument,
      lang,
    });
    if (!result.success) throw new Error(result.message);
    clearUserState(ctx.userId);
    await sendScreen(bot, chatId, result.report, keyboard);
  } catch (err) {
    // The download address contains the bot token, so it must not reach the logs.
    logger.error(`Media check failed for user ${ctx.userId}: ${String(err.message).replace(/bot\d+:[\w-]+/g, "bot***")}`);
    await sendScreen(bot, chatId, ui("verify.failed", lang), keyboard);
  }
  if (status) await bot.deleteMessage(chatId, status.message_id).catch(() => {});
}

module.exports = { getMediaFile, promptForMedia, checkMedia };
