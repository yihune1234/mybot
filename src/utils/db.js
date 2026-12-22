const mongoose = require("mongoose");
const logger = require("./logger");

let isDbConnected = false;
let reconnectTimer = null;
let isClosing = false;

/** Bring local files and MongoDB together. Runs after every (re)connect. */
async function syncAll() {
  // Loaded here because these services depend on this module.
  const { importLegacyConfig } = require("../services/businessConfigService");
  const { syncCollectionsWithDB } = require("../services/contentStore");
  const { syncLeadsWithDB } = require("../services/leadService");
  const { restoreUsersFromDB } = require("../services/userService");

  for (const step of [importLegacyConfig, syncCollectionsWithDB, syncLeadsWithDB, restoreUsersFromDB]) {
    try {
      await step();
    } catch (err) {
      logger.warn(`Database sync step ${step.name} failed: ${err.message}`);
    }
  }
}

async function connectDB() {
  const uri = process.env.MONGO_URI;
  if (!uri) {
    logger.warn("MONGO_URI is not set. Content is stored in local files only.");
    isDbConnected = false;
    return false;
  }

  try {
    mongoose.set("strictQuery", false);
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 30000,
      connectTimeoutMS: 30000,
      socketTimeoutMS: 45000,
    });
    isDbConnected = true;
    logger.info("MongoDB connected.");

    await syncAll();
    return true;
  } catch (err) {
    isDbConnected = false;
    logger.warn(`MongoDB connection failed: ${err.message}. Using local files and retrying in the background.`);

    // Schedule automatic background reconnect retry
    if (!reconnectTimer) {
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        logger.info("Retrying MongoDB connection...");
        connectDB();
      }, 10000);
    }

    return false;
  }
}

mongoose.connection.on("disconnected", () => {
  isDbConnected = false;
  if (isClosing) return;
  logger.warn("MongoDB disconnected. Falling back to local storage.");
  if (!reconnectTimer) {
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connectDB();
    }, 10000);
  }
});

mongoose.connection.on("reconnected", () => {
  isDbConnected = true;
  logger.info("MongoDB reconnected.");
  syncAll();
});

function isConnected() {
  return isDbConnected && mongoose.connection.readyState === 1;
}

async function disconnectDB() {
  isClosing = true;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (isDbConnected) {
    await mongoose.disconnect();
    isDbConnected = false;
  }
}

module.exports = {
  connectDB,
  disconnectDB,
  isConnected,
  mongoose
};
