const { loadJSON } = require("../utils/dataStore");
const { schedule, flush: flushPendingWrites } = require("../utils/writeBatcher");
const logger = require("../utils/logger");
const { STATS_FILE, USER_LIST_FILE } = require("../utils/constants");
const { isConnected } = require("../utils/db");
const User = require("../models/User");

let stats = loadJSON(STATS_FILE, {});
let userList = loadJSON(USER_LIST_FILE, []);

function trackUser(msg) {
  if (!msg || !msg.from) return;
  const uid = msg.from.id;
  const now = new Date().toISOString();

  if (!stats[uid]) {
    stats[uid] = {
      firstSeen: now,
      lastSeen: now,
      messageCount: 0,
      language: msg.from.language_code || "unknown",
    };
    if (!userList.find((u) => u.id === uid)) {
      userList.push({
        id: uid,
        firstName: msg.from.first_name || "",
        username: msg.from.username || "",
      });
    }
  } else {
    stats[uid].lastSeen = now;
    if (msg.from.language_code) stats[uid].language = msg.from.language_code;
    const entry = userList.find((u) => u.id === uid);
    if (entry) {
      entry.firstName = msg.from.first_name || entry.firstName;
      entry.username = msg.from.username || "";
    } else {
      userList.push({ id: uid, firstName: msg.from.first_name || "", username: msg.from.username || "" });
    }
  }
  stats[uid].messageCount++;
  schedule(STATS_FILE, stats);
  schedule(USER_LIST_FILE, userList);

  // Async selective persistence in MongoDB
  if (isConnected()) {
    User.findOneAndUpdate(
      { telegramId: uid },
      {
        $set: {
          username: msg.from.username || null,
          firstName: msg.from.first_name || null,
          languageCode: msg.from.language_code || "en",
          lastSeen: new Date(),
        },
        $setOnInsert: {
          firstSeen: new Date(),
        },
      },
      { upsert: true, returnDocument: "after" }
    ).catch((err) => {
      logger.warn(`Failed to sync user ${uid} to MongoDB: ${err.message}`);
    });
  }
}

function getUserStats(userId) {
  return stats[userId] || null;
}

function getUserById(userId) {
  return userList.find((u) => u.id === userId) || null;
}

function findUser(query) {
  const trimmed = String(query || "").trim();
  if (/^\d+$/.test(trimmed)) {
    const idNum = Number(trimmed);
    if (stats[idNum]) return { id: idNum, ...stats[idNum] };
  }
  const userEntry = userList.find(
    (u) => u.username && u.username.toLowerCase() === trimmed.toLowerCase()
  );
  if (userEntry && stats[userEntry.id]) {
    return { id: userEntry.id, ...stats[userEntry.id] };
  }
  return null;
}

function getGlobalStats() {
  const totalUsers = userList.length;
  const totalMessages = Object.values(stats).reduce(
    (sum, s) => sum + (s.messageCount || 0),
    0
  );
  const topUsers = Object.entries(stats)
    .sort((a, b) => (b[1].messageCount || 0) - (a[1].messageCount || 0))
    .slice(0, 5)
    .map(([id, s]) => `  • ${id}: ${s.messageCount} msgs`);
  return { totalUsers, totalMessages, topUsers };
}

function setUserLanguage(userId, lang) {
  if (!stats[userId]) {
    stats[userId] = {
      firstSeen: new Date().toISOString(),
      lastSeen: new Date().toISOString(),
      messageCount: 0,
      language: "unknown",
    };
  }
  stats[userId].preferredLanguage = lang;
  stats[userId].languageSelected = true;
  schedule(STATS_FILE, stats);

  if (isConnected()) {
    User.updateOne(
      { telegramId: userId },
      { $set: { preferredLanguage: lang, lastSeen: new Date() } },
      { upsert: true }
    ).catch((err) => logger.warn(`Failed to sync language to MongoDB for ${userId}: ${err.message}`));
  }
}

function getUserLanguage(userId) {
  const s = stats[userId];
  return s?.preferredLanguage || null;
}

function hasSelectedLanguage(userId) {
  return !!(stats[userId]?.languageSelected);
}

function isNewUser(userId) {
  return !stats[userId] || !stats[userId].firstSeen;
}

/** Reload the user list and language choices when the local files were lost. */
async function restoreUsersFromDB() {
  if (!isConnected()) return;
  const users = await User.find({}).lean();
  const knownIds = new Set(userList.map((u) => u.id));

  for (const user of users) {
    const id = user.telegramId;
    if (!knownIds.has(id)) userList.push({ id, firstName: user.firstName || "", username: user.username || "" });
    if (!stats[id]) {
      stats[id] = {
        firstSeen: new Date(user.firstSeen || Date.now()).toISOString(),
        lastSeen: new Date(user.lastSeen || Date.now()).toISOString(),
        messageCount: 0,
        language: user.languageCode || "unknown",
      };
    }
    if (user.preferredLanguage && !stats[id].languageSelected) {
      stats[id].preferredLanguage = user.preferredLanguage;
      stats[id].languageSelected = true;
    }
  }
  schedule(STATS_FILE, stats);
  schedule(USER_LIST_FILE, userList);
}

function getAllUsers() {
  return userList;
}

function getStats() {
  return stats;
}

/** Write any batched changes to disk immediately. Called on shutdown. */
function flush() {
  flushPendingWrites();
}

module.exports = {
  trackUser,
  getUserStats,
  getUserById,
  findUser,
  getGlobalStats,
  getAllUsers,
  getStats,
  setUserLanguage,
  getUserLanguage,
  hasSelectedLanguage,
  isNewUser,
  restoreUsersFromDB,
  flush,
};
