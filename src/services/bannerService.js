const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const logger = require("../utils/logger");
const { getLangCode } = require("./i18nService");

/**
 * Banner images above the main screens.
 *
 * Telegram loads a banner from this bot's own web address and shows it as a link
 * preview. The message stays a text message, so buttons can keep editing it.
 * Without a public https address (local polling) the screens are text only.
 */
const BANNER_DIR = path.resolve(__dirname, "..", "..", "assets", "banners");
const ROUTE = "/banners/";
const FILE_NAME = /^[a-z]+-(en|om|am)\.jpg$/;

const files = new Map();
let baseUrl = "";

/** Reads the images once. Only these files can ever be served. */
function enableBanners(publicUrl) {
  baseUrl = "";
  files.clear();
  if (!/^https:\/\//i.test(publicUrl || "")) return;
  try {
    for (const name of fs.readdirSync(BANNER_DIR).filter((file) => FILE_NAME.test(file))) {
      const content = fs.readFileSync(path.join(BANNER_DIR, name));
      files.set(name, { content, version: crypto.createHash("sha256").update(content).digest("hex").slice(0, 8) });
    }
    baseUrl = publicUrl;
  } catch (err) {
    logger.warn(`Banners are off: ${err.message}`);
  }
}

/** The version changes with the image, because Telegram remembers previews by address. */
function getBannerUrl(name, lang) {
  if (!baseUrl || !name) return "";
  const file = [`${name}-${getLangCode(lang)}.jpg`, `${name}-en.jpg`].find((candidate) => files.has(candidate));
  return file ? `${baseUrl}${ROUTE}${file}?v=${files.get(file).version}` : "";
}

/** Answers a request for a banner. Returns false when the request is for something else. */
function serveBanner(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  const pathname = req.url.split("?")[0];
  if (!pathname.startsWith(ROUTE)) return false;

  const file = files.get(pathname.slice(ROUTE.length));
  if (!file) {
    res.writeHead(404);
    res.end();
    return true;
  }
  res.writeHead(200, {
    "Content-Type": "image/jpeg",
    "Content-Length": file.content.length,
    "Cache-Control": "public, max-age=31536000, immutable",
  });
  res.end(req.method === "HEAD" ? undefined : file.content);
  return true;
}

module.exports = { enableBanners, getBannerUrl, serveBanner };
