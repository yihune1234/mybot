const { createCollection } = require("./contentStore");
const logger = require("../utils/logger");
const { BLOCKED_USERS_FILE } = require("../utils/constants");

const store = createCollection("blocked_users", BLOCKED_USERS_FILE, {});

function blockUser(userId, reason, blockedBy) {
  const blockedUsers = store.get();
  blockedUsers[userId] = {
    blockedAt: new Date().toISOString(),
    reason: reason || "No reason provided",
    blockedBy: blockedBy || "admin",
  };
  store.set(blockedUsers);
  logger.info(`User ${userId} blocked: ${reason}`);
  return blockedUsers[userId];
}

function unblockUser(userId) {
  const blockedUsers = store.get();
  if (!blockedUsers[userId]) return false;
  delete blockedUsers[userId];
  store.set(blockedUsers);
  logger.info(`User ${userId} unblocked`);
  return true;
}

function isBlocked(userId) {
  return !!store.get()[userId];
}

function getBlockedUsers() {
  return store.get();
}

function getBlockReason(userId) {
  return store.get()[userId]?.reason || null;
}

module.exports = {
  blockUser,
  unblockUser,
  isBlocked,
  getBlockedUsers,
  getBlockReason,
};
