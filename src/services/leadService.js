const { loadJSON, saveJSON } = require("../utils/dataStore");
const logger = require("../utils/logger");
const { LEADS_FILE, QUOTES_FILE } = require("../utils/constants");
const { createReference } = require("../utils/helpers");
const { isConnected } = require("../utils/db");
const Lead = require("../models/Lead");
const { createCollection, mergeById } = require("./contentStore");
const { getServiceById } = require("./serviceCatalogService");

const LEAD_STATUSES = ["new", "contacted", "qualified", "proposal", "won", "lost"];

let leadsCache = null;
const quoteStore = createCollection("quotes", QUOTES_FILE, [], { merge: mergeById("quoteId") });

function getAllLeads() {
  if (!leadsCache) leadsCache = loadJSON(LEADS_FILE, []);
  return leadsCache;
}

function saveLeads(leads) {
  leadsCache = leads;
  return saveJSON(LEADS_FILE, leadsCache);
}

const getAllQuotes = () => quoteStore.get();

async function createLead(data) {
  const now = new Date().toISOString();
  const lead = {
    leadId: createReference("R", getLeadById),
    telegramId: Number(data.telegramId),
    customerName: data.customerName || "Customer",
    username: data.username || null,
    serviceType: data.serviceType || "General consultation",
    serviceId: data.serviceId || null,
    businessType: data.businessType || "",
    projectDescription: data.projectDescription || "",
    budgetTimeline: data.budgetTimeline || data.budget || "Flexible",
    contactInfo: data.contactInfo || data.contact || "N/A",
    quoteEstimate: data.quoteEstimate || null,
    currency: data.currency || "USD",
    lang: data.lang || "english",
    status: "new",
    replies: [],
    createdAt: now,
    updatedAt: now,
  };

  const savedLocally = saveLeads([lead, ...getAllLeads()]);
  let savedToDatabase = false;
  if (isConnected()) {
    try {
      await Lead.create(lead);
      savedToDatabase = true;
    } catch (err) {
      logger.warn(`Failed to write lead ${lead.leadId} to MongoDB: ${err.message}`);
    }
  }
  if (!savedLocally && !savedToDatabase) throw new Error("The request could not be saved.");
  logger.info(`Lead ${lead.leadId} created for user ${data.telegramId}`);

  if (data.serviceId || data.quoteEstimate) createQuoteRecord(lead);
  return lead;
}

function createQuoteRecord(lead) {
  const service = lead.serviceId ? getServiceById(lead.serviceId) : null;
  const quote = {
    quoteId: `quote_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    leadId: lead.leadId,
    telegramId: lead.telegramId,
    customerName: lead.customerName,
    serviceId: lead.serviceId,
    serviceName: service ? service.name : lead.serviceType,
    estimatedPrice: service ? service.startingPrice : lead.quoteEstimate,
    currency: service ? service.currency : lead.currency,
    status: "draft",
    createdAt: new Date().toISOString(),
  };
  quoteStore.set([quote, ...getAllQuotes()]);
  return quote;
}

function getLeadById(leadId) {
  return getAllLeads().find((lead) => lead.leadId === leadId) || null;
}

function updateLead(leadId, changes) {
  const lead = getLeadById(leadId);
  if (!lead) return null;

  Object.assign(lead, changes, { updatedAt: new Date().toISOString() });
  saveLeads(getAllLeads());

  if (isConnected()) {
    Lead.updateOne({ leadId }, { $set: { ...changes, updatedAt: new Date() } })
      .catch((err) => logger.warn(`Failed to update lead ${leadId} in MongoDB: ${err.message}`));
  }
  return lead;
}

async function updateLeadStatus(leadId, newStatus) {
  if (!LEAD_STATUSES.includes(newStatus)) return null;
  const isFinal = newStatus === "won" || newStatus === "lost";
  return updateLead(leadId, isFinal ? { status: newStatus, awaitingStaff: false } : { status: newStatus });
}

function recordLeadReply(leadId, text, staffId) {
  const lead = getLeadById(leadId);
  if (!lead) return null;
  const reply = { text, staffId: Number(staffId), sentAt: new Date().toISOString() };
  return updateLead(leadId, {
    replies: [...(lead.replies || []), reply],
    status: !lead.status || lead.status === "new" ? "contacted" : lead.status,
    awaitingStaff: false,
  });
}

/** A further message from the customer about their own request. */
function recordLeadMessage(leadId, text) {
  const lead = getLeadById(leadId);
  if (!lead) return null;
  const message = { text, from: "customer", sentAt: new Date().toISOString() };
  return updateLead(leadId, { replies: [...(lead.replies || []), message], awaitingStaff: true });
}

function getLeadSummary() {
  const leads = getAllLeads();
  const summary = { total: leads.length };
  for (const status of LEAD_STATUSES) summary[status] = 0;
  for (const lead of leads) {
    summary[LEAD_STATUSES.includes(lead.status) ? lead.status : "new"]++;
  }
  return summary;
}

/** Send leads missing from MongoDB, and load leads missing from this machine. */
async function syncLeadsWithDB() {
  if (!isConnected()) return;

  const remote = await Lead.find({}).lean();
  const remoteIds = new Set(remote.map((lead) => lead.leadId));
  for (const lead of getAllLeads()) {
    if (remoteIds.has(lead.leadId)) continue;
    try {
      await Lead.create(lead);
    } catch (err) {
      logger.warn(`Failed to sync lead ${lead.leadId} to MongoDB: ${err.message}`);
    }
  }

  const toIso = (value) => (value ? new Date(value).toISOString() : null);
  const restored = remote.map(({ _id, __v, ...lead }) => ({
    ...lead,
    createdAt: toIso(lead.createdAt),
    updatedAt: toIso(lead.updatedAt),
  }));
  saveLeads(mergeById("leadId")(getAllLeads(), restored));
}

module.exports = {
  LEAD_STATUSES,
  createLead,
  getAllLeads,
  getLeadById,
  updateLeadStatus,
  recordLeadReply,
  recordLeadMessage,
  getLeadSummary,
  getAllQuotes,
  syncLeadsWithDB,
};
