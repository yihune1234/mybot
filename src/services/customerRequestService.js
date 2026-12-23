const leads = require("./leadService");
const inquiries = require("./inquiryService");

/**
 * A customer's own requests: service requests ("lead") and questions or feedback
 * ("inq") in one shape. Every function checks that the request belongs to the user.
 */
const SOURCES = {
  lead: {
    list: leads.getAllLeads,
    find: leads.getLeadById,
    addMessage: leads.recordLeadMessage,
    toRequest: (lead) => ({ id: lead.leadId, type: "service", title: lead.serviceType, message: lead.projectDescription }),
  },
  inq: {
    list: inquiries.getAllInquiries,
    find: inquiries.getInquiryById,
    addMessage: inquiries.recordInquiryMessage,
    toRequest: (inquiry) => ({ id: inquiry.id, type: inquiry.type, title: inquiry.message, message: inquiry.message }),
  },
};

function toRequest(kind, item) {
  return {
    kind,
    ...SOURCES[kind].toRequest(item),
    status: item.status || "new",
    createdAt: item.createdAt || "",
    replies: item.replies || [],
    telegramId: item.telegramId,
    customerName: item.customerName,
    username: item.username,
  };
}

const isOwner = (item, userId) => !!item && Number(item.telegramId) === Number(userId);

/** Newest first. */
function getRequestsOf(userId) {
  return Object.keys(SOURCES)
    .flatMap((kind) => SOURCES[kind].list().filter((item) => isOwner(item, userId)).map((item) => toRequest(kind, item)))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

function findRequest(userId, kind, id) {
  const item = SOURCES[kind]?.find(id);
  return isOwner(item, userId) ? toRequest(kind, item) : null;
}

function addCustomerMessage(userId, kind, id, text) {
  if (!findRequest(userId, kind, id)) return null;
  const item = SOURCES[kind].addMessage(id, text);
  return item ? toRequest(kind, item) : null;
}

module.exports = { getRequestsOf, findRequest, addCustomerMessage };
