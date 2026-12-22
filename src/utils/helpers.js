function randomPick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function escapeHTML(text) {
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Turn text written by an administrator into safe HTML. Everything is escaped
 * first; *bold* and _italic_ are then kept as formatting.
 */
function richText(text) {
  return escapeHTML(text || "")
    .replace(/(^|[\s("])\*([^*\n]+)\*(?=$|[\s.,!?:;)"])/gm, "$1<b>$2</b>")
    .replace(/(^|[\s("])_([^_\n]+)_(?=$|[\s.,!?:;)"])/gm, "$1<i>$2</i>");
}

/** Plain version of an HTML message, for when Telegram rejects the formatting. */
function stripHTML(html) {
  return String(html)
    .replace(/<\/?(b|i|u|s|code|pre|a)(\s[^>]*)?>/gi, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function isHttpUrl(value) {
  try {
    const url = new URL(String(value));
    return (url.protocol === "https:" || url.protocol === "http:") && url.hostname.includes(".");
  } catch (_) {
    return false;
  }
}

function formatTime(ms) {
  if (ms < 1000) return `${ms.toFixed(0)}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  return `${(ms / 60000).toFixed(1)}min`;
}

function formatDate(isoString) {
  return new Date(isoString).toLocaleDateString();
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function extractCity(text) {
  const patterns = [
    /weather\s+(?:in|for|at)\s+([a-z\s]+?)(?:\s*\?|\s*$)/i,
    /(?:in|for|at)\s+([a-z\s]+?)(?:\s*\?|\s*$)/i,
    /weather\s+([a-z\s]+?)(?:\s*\?|\s*$)/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) return match[1].trim();
  }
  return null;
}

function truncate(str, maxLen = 60) {
  return str.length > maxLen ? str.substring(0, maxLen) + "..." : str;
}

module.exports = {
  randomPick,
  escapeHTML,
  richText,
  stripHTML,
  isHttpUrl,
  formatTime,
  formatDate,
  sleep,
  extractCity,
  truncate,
};
