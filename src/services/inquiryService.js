const { createCollection, mergeById } = require("./contentStore");
const { INQUIRIES_FILE } = require("../utils/constants");
const { createReference } = require("../utils/helpers");

/** Customer questions and feedback. Service requests are leads (leadService). */
const INQUIRY_TYPES = ["question", "feedback"];
const INQUIRY_STATUSES = ["new", "answered", "closed"];

const store = createCollection("inquiries", INQUIRIES_FILE, [], { merge: mergeById("id") });

const getAllInquiries = () => store.get();
const getInquiryById = (id) => getAllInquiries().find((item) => item.id === id) || null;

function createInquiry({ type, telegramId, customerName, username, message, lang }) {
  if (!INQUIRY_TYPES.includes(type)) throw new Error(`Unknown inquiry type: ${type}`);
  const now = new Date().toISOString();
  const inquiry = {
    id: createReference(type === "feedback" ? "F" : "Q", getInquiryById),
    type,
    telegramId: Number(telegramId),
    customerName: customerName || "Customer",
    username: username || null,
    message,
    lang: lang || "english",
    status: "new",
    replies: [],
    createdAt: now,
    updatedAt: now,
  };
  if (!store.set([inquiry, ...getAllInquiries()])) throw new Error("The inquiry could not be saved.");
  return inquiry;
}

function updateInquiry(id, changes) {
  const list = getAllInquiries();
  const index = list.findIndex((item) => item.id === id);
  if (index === -1) return null;
  list[index] = { ...list[index], ...changes, updatedAt: new Date().toISOString() };
  store.set(list);
  return list[index];
}

function setInquiryStatus(id, status) {
  if (!INQUIRY_STATUSES.includes(status)) return null;
  return updateInquiry(id, status === "closed" ? { status, awaitingStaff: false } : { status });
}

function recordInquiryReply(id, text, staffId) {
  const inquiry = getInquiryById(id);
  if (!inquiry) return null;
  const reply = { text, staffId: Number(staffId), sentAt: new Date().toISOString() };
  return updateInquiry(id, { status: "answered", awaitingStaff: false, replies: [...(inquiry.replies || []), reply] });
}

/** The customer wrote again, so the inquiry needs an answer again. */
function recordInquiryMessage(id, text) {
  const inquiry = getInquiryById(id);
  if (!inquiry) return null;
  const message = { text, from: "customer", sentAt: new Date().toISOString() };
  return updateInquiry(id, { status: "new", awaitingStaff: true, replies: [...(inquiry.replies || []), message] });
}

function getInquirySummary() {
  const list = getAllInquiries();
  return {
    total: list.length,
    new: list.filter((item) => item.status === "new").length,
    answered: list.filter((item) => item.status === "answered").length,
    closed: list.filter((item) => item.status === "closed").length,
  };
}

module.exports = {
  INQUIRY_TYPES,
  INQUIRY_STATUSES,
  getAllInquiries,
  getInquiryById,
  createInquiry,
  setInquiryStatus,
  recordInquiryReply,
  recordInquiryMessage,
  getInquirySummary,
};
