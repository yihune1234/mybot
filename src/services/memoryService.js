const { loadJSON } = require("../utils/dataStore");
const { schedule, flush: flushPendingWrites } = require("../utils/writeBatcher");
const {
  MEMORY_FILE,
  MEMORY_MAX_MESSAGES,
  MEMORY_SUMMARY_THRESHOLD,
  STATE_IDLE,
} = require("../utils/constants");

// An unfinished form is dropped after a day, so a later message is not read as an answer.
const STATE_EXPIRY_MS = 24 * 60 * 60 * 1000;

let memories = migrateData(loadJSON(MEMORY_FILE, {}));

function migrateData(raw) {
  for (const [userId, data] of Object.entries(raw)) {
    if (Array.isArray(data)) {
      raw[userId] = {
        messages: data,
        summary: null,
        session: { state: STATE_IDLE, stateData: {}, lastIntent: null, lastIntentTime: null, selectedService: null },
      };
    } else if (data && typeof data === "object") {
      if (!data.messages) data.messages = [];
      if (!data.session) {
        data.session = { state: STATE_IDLE, stateData: {}, lastIntent: null, lastIntentTime: null, selectedService: null };
      }
    }
  }
  return raw;
}

function ensureUserSession(userId) {
  if (!memories[userId]) {
    memories[userId] = {
      messages: [],
      summary: null,
      session: {
        state: STATE_IDLE,
        stateData: {},
        lastIntent: null,
        lastIntentTime: null,
        selectedService: null,
      },
    };
  } else if (!memories[userId].session) {
    memories[userId].session = {
      state: STATE_IDLE,
      stateData: {},
      lastIntent: null,
      lastIntentTime: null,
      selectedService: null,
    };
  }
}

function addMemory(userId, role, text) {
  ensureUserSession(userId);

  const entry = { role, text, timestamp: Date.now() };
  memories[userId].messages.push(entry);

  if (memories[userId].messages.length > MEMORY_SUMMARY_THRESHOLD) {
    const old = memories[userId].messages.slice(
      0,
      memories[userId].messages.length - MEMORY_MAX_MESSAGES
    );
    memories[userId].summary = generateSummary(old, memories[userId].summary);
    memories[userId].messages = memories[userId].messages.slice(-MEMORY_MAX_MESSAGES);
  } else if (memories[userId].messages.length > MEMORY_MAX_MESSAGES) {
    memories[userId].messages = memories[userId].messages.slice(-MEMORY_MAX_MESSAGES);
  }

  schedule(MEMORY_FILE, memories);
}

function generateSummary(messages, _previousSummary) {
  const topics = new Set();
  const userMessages = messages.filter((m) => m.role === "user").map((m) => m.text);
  for (const msg of userMessages) {
    const words = msg.toLowerCase().split(/\s+/);
    words.forEach((w) => {
      if (w.length > 3) topics.add(w);
    });
  }
  const topicList = [...topics].slice(0, 10).join(", ");
  const count = userMessages.length;
  return `${count} previous messages | Topics: ${topicList || "general"}`;
}

function getMemoryString(userId) {
  if (!memories[userId] || memories[userId].messages.length === 0) return null;
  const msgs = memories[userId].messages.slice(-5);
  let output = msgs
    .map((m) => `${m.role === "user" ? "You" : "Bot"}: ${m.text}`)
    .join("\n");
  if (memories[userId].summary) {
    output = `${memories[userId].summary}\n\n${output}`;
  }
  return output;
}

function getContext(userId) {
  const mem = memories[userId];
  if (!mem) return null;
  return {
    recentMessages: mem.messages.slice(-5),
    summary: mem.summary,
    messageCount: mem.messages.length,
    session: mem.session || {},
  };
}

// Conversation State & Context Management
function getUserState(userId) {
  ensureUserSession(userId);
  const { state, stateUpdatedAt } = memories[userId].session;
  if (state && state !== STATE_IDLE && Date.now() - (stateUpdatedAt || 0) > STATE_EXPIRY_MS) {
    clearUserState(userId);
  }
  return {
    state: memories[userId].session.state || STATE_IDLE,
    data: memories[userId].session.stateData || {},
  };
}

/** Update the current state and add to its data. Use startUserState for a new form. */
function setUserState(userId, state, data = {}) {
  ensureUserSession(userId);
  memories[userId].session.stateUpdatedAt = Date.now();
  memories[userId].session.state = state;
  memories[userId].session.stateData = {
    ...(memories[userId].session.stateData || {}),
    ...data,
  };
  schedule(MEMORY_FILE, memories);
}

/** Begin a new form without data left over from an earlier one. */
function startUserState(userId, state, data = {}) {
  clearUserState(userId);
  setUserState(userId, state, data);
}

function clearUserState(userId) {
  const session = memories[userId]?.session;
  if (session && (session.state !== STATE_IDLE || Object.keys(session.stateData || {}).length > 0)) {
    memories[userId].session.state = STATE_IDLE;
    memories[userId].session.stateData = {};
    schedule(MEMORY_FILE, memories);
  }
}

function getLastIntent(userId) {
  if (!memories[userId] || !memories[userId].session) return null;
  return memories[userId].session.lastIntent || null;
}

function setLastIntent(userId, intent) {
  ensureUserSession(userId);
  memories[userId].session.lastIntent = intent;
  memories[userId].session.lastIntentTime = Date.now();
  schedule(MEMORY_FILE, memories);
}

function getSelectedService(userId) {
  if (!memories[userId] || !memories[userId].session) return null;
  return memories[userId].session.selectedService || null;
}

function setSelectedService(userId, service) {
  ensureUserSession(userId);
  memories[userId].session.selectedService = service;
  schedule(MEMORY_FILE, memories);
}

function clearMemory(userId) {
  delete memories[userId];
  schedule(MEMORY_FILE, memories);
}

function getAllMemories() {
  return memories;
}

/** Write any batched changes to disk immediately. Called on shutdown. */
function flush() {
  flushPendingWrites();
}

module.exports = {
  addMemory,
  getMemoryString,
  getContext,
  clearMemory,
  getAllMemories,
  getUserState,
  setUserState,
  startUserState,
  clearUserState,
  getLastIntent,
  setLastIntent,
  getSelectedService,
  setSelectedService,
  flush,
};
