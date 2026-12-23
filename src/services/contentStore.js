const fs = require("fs");
const logger = require("../utils/logger");
const { loadJSON, saveJSON } = require("../utils/dataStore");
const { isConnected } = require("../utils/db");
const ContentCollection = require("../models/ContentCollection");

/**
 * Shared storage for content that administrators manage.
 *
 * Every collection is kept in a local JSON file and, when MongoDB is connected,
 * mirrored there. Hosts with a temporary disk therefore keep their content
 * after a redeploy. Without MongoDB the bot runs on the local files alone.
 */
const registry = new Map();
const pendingWrites = new Map();

/**
 * options.normalize(value) - upgrades stored content to the current shape
 * options.merge(local, remote) - combines both copies instead of picking one
 */
function createCollection(key, filePath, defaultValue, options = {}) {
  if (registry.has(key)) return registry.get(key);

  const normalize = options.normalize || ((value) => value);
  // A new host starts with an empty disk. Anything written there before the
  // database answers must not replace the stored content.
  const startedWithFile = fs.existsSync(filePath);
  let cache = null;

  const collection = {
    key,
    filePath,
    startedWithFile,
    merge: options.merge || null,
    get() {
      if (cache === null) cache = normalize(loadJSON(filePath, defaultValue));
      return cache;
    },
    set(value) {
      cache = value;
      const saved = saveJSON(filePath, cache);
      pushToDatabase(key, cache);
      return saved;
    },
    /** Replace the content with the database copy, without writing it back. */
    adopt(value, savedAt) {
      cache = normalize(value);
      if (!saveJSON(filePath, cache) || !savedAt) return;
      const time = new Date(savedAt);
      try { fs.utimesSync(filePath, time, time); } catch (_) {}
    },
    localSavedAt() {
      try {
        return fs.statSync(filePath).mtimeMs;
      } catch (_) {
        return 0;
      }
    },
  };

  registry.set(key, collection);
  return collection;
}

/** Writes for one key run in order, so an older value never lands last. */
function pushToDatabase(key, value) {
  if (!isConnected()) return Promise.resolve(false);

  const snapshot = structuredClone(value);
  const savedAt = Date.now();
  const previous = pendingWrites.get(key) || Promise.resolve();
  const next = previous
    .then(() => ContentCollection.updateOne({ key }, { $set: { value: snapshot, savedAt } }, { upsert: true }))
    .then(() => true)
    .catch((err) => {
      logger.warn(`Could not mirror "${key}" to MongoDB: ${err.message}. The local copy is saved.`);
      return false;
    });
  pendingWrites.set(key, next);
  return next;
}

/** After connecting, bring the local copy and the database copy together. */
async function syncCollectionsWithDB() {
  if (!isConnected()) return;

  for (const collection of registry.values()) {
    try {
      const doc = await ContentCollection.findOne({ key: collection.key }).lean();
      const hasRemote = !!doc && doc.value !== null && doc.value !== undefined;
      const localSavedAt = collection.localSavedAt();
      const hasLocal = localSavedAt > 0;

      if (hasRemote && hasLocal && collection.merge) {
        // Both sides hold list-type content: merge by id, later update wins.
        collection.set(collection.merge(collection.get(), doc.value));
        logger.info(`Merged "${collection.key}" with MongoDB.`);
      } else if (hasRemote && !hasLocal) {
        // No local copy yet: load from the database.
        collection.adopt(doc.value, doc.savedAt);
        logger.info(`Loaded "${collection.key}" from MongoDB.`);
      } else if (hasRemote && hasLocal) {
        // Both sides have content and there is no merge function: keep the
        // local edits authoritative instead of letting clock skew decide, and
        // mirror them to the database so the remote copy is updated.
        await pushToDatabase(collection.key, collection.get());
        logger.info(`Kept local "${collection.key}" and mirrored it to MongoDB.`);
      } else if (hasLocal) {
        await pushToDatabase(collection.key, collection.get());
        logger.info(`Mirrored "${collection.key}" to MongoDB.`);
      }

      // From here on the local copy is current, also after a reconnect.
      collection.startedWithFile = true;
    } catch (err) {
      logger.warn(`Could not sync "${collection.key}" with MongoDB: ${err.message}`);
    }
  }
}

async function flushPendingWrites() {
  await Promise.allSettled(pendingWrites.values());
}

/** Union of two record lists. When both hold a record, the later update wins. */
function mergeById(idField = "id") {
  return (local, remote) => {
    const byId = new Map();
    for (const record of [...(remote || []), ...(local || [])]) {
      const existing = byId.get(record[idField]);
      if (!existing || String(record.updatedAt || "") >= String(existing.updatedAt || "")) {
        byId.set(record[idField], record);
      }
    }
    return [...byId.values()].sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
  };
}

module.exports = { createCollection, syncCollectionsWithDB, flushPendingWrites, mergeById };
