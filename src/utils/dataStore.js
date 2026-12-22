const fs = require("fs");
const path = require("path");
const logger = require("./logger");

/**
 * Defaults are cloned so callers can edit what they receive without changing
 * the shared default object.
 */
function cloneDefault(value) {
  return value && typeof value === "object" ? structuredClone(value) : value;
}

function loadJSON(filePath, defaultValue) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, "utf-8");
  } catch (err) {
    if (err.code !== "ENOENT") logger.error(`Failed to read ${filePath}: ${err.message}`);
    return cloneDefault(defaultValue);
  }

  try {
    return JSON.parse(raw);
  } catch (err) {
    // Keep the damaged file. Returning the default and saving over it would
    // destroy data that may still be recoverable by hand.
    const backupPath = `${filePath}.corrupt-${Date.now()}`;
    try {
      fs.renameSync(filePath, backupPath);
      logger.error(`${filePath} is not valid JSON (${err.message}). Kept a copy at ${backupPath}.`);
    } catch (renameErr) {
      logger.error(`${filePath} is not valid JSON and could not be set aside: ${renameErr.message}`);
    }
    return cloneDefault(defaultValue);
  }
}

/**
 * Write to a temporary file, then rename it into place. A crash during the
 * write leaves the previous version of the file untouched.
 */
function saveJSON(filePath, data) {
  const tempPath = `${filePath}.${process.pid}.tmp`;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), "utf-8");
    fs.renameSync(tempPath, filePath);
    return true;
  } catch (err) {
    logger.error(`Failed to save ${filePath}: ${err.message}`);
    try { fs.unlinkSync(tempPath); } catch (_) {}
    return false;
  }
}

module.exports = { loadJSON, saveJSON };
