/**
 * Checks how local files and MongoDB are kept together. The database models are
 * replaced by an in-memory stand-in, so no MongoDB server is used.
 */
require("./test_support");
const assert = require("assert");
const mongoose = require("mongoose");

const ContentCollection = require("./src/models/ContentCollection");
const BusinessConfig = require("./src/models/BusinessConfig");
const Lead = require("./src/models/Lead");
const User = require("./src/models/User");

const db = { content: new Map(), leads: [], users: [], failWrites: false };
const lean = (value) => ({ lean: async () => structuredClone(value) });

mongoose.connect = async () => {};
Object.defineProperty(mongoose.connection, "readyState", { get: () => 1 });
ContentCollection.findOne = ({ key }) => lean(db.content.get(key) || null);
ContentCollection.exists = async ({ key }) => db.content.has(key);
ContentCollection.updateOne = async ({ key }, { $set }) => {
  if (db.failWrites) throw new Error("connection lost");
  db.content.set(key, { key, ...structuredClone($set) });
};
BusinessConfig.findOne = () => lean({ company: { phone: "+251911111111" }, operatingMode: "rule_based" });
Lead.find = () => lean(db.leads);
Lead.create = async (lead) => {
  if (db.failWrites) throw new Error("connection lost");
  // The real schema checks the record, so a wrong field name or type is found here.
  await new Lead(lead).validate();
  db.leads.push(structuredClone(lead));
};
Lead.updateOne = async ({ leadId }, { $set }) => Object.assign(db.leads.find((l) => l.leadId === leadId), structuredClone($set));
User.find = () => lean(db.users);
User.updateOne = async () => {};
User.findOneAndUpdate = async () => {};

process.env.MONGO_URI = "mongodb://stand-in";
const { connectDB } = require("./src/utils/db");
const { flushPendingWrites, syncCollectionsWithDB } = require("./src/services/contentStore");
const { getConfig, updateCompanyProfile } = require("./src/services/businessConfigService");
const { getAllServices, updateService } = require("./src/services/serviceCatalogService");
const { getAllInquiries, createInquiry } = require("./src/services/inquiryService");
const leads = require("./src/services/leadService");
const { getUserLanguage, getAllUsers } = require("./src/services/userService");
const { getUserRole } = require("./src/services/rbacService");

const pass = (text) => console.log(`PASS  ${text}`);

(async () => {
  const savedAt = Date.now() - 60000;
  const storedService = { id: "srv_stored", name: "Stored service", category: "Software Development", description: "x", features: [], isActive: true };
  const storedInquiry = { id: "Q-STORED", type: "question", telegramId: 5, message: "Earlier", status: "new", replies: [], createdAt: "2026-01-01", updatedAt: "2026-01-01" };
  db.content.set("services", { key: "services", value: [storedService], savedAt });
  db.content.set("inquiries", { key: "inquiries", value: [storedInquiry], savedAt });
  db.content.set("roles", { key: "roles", value: { adminIds: [1], primaryAdminId: 1, staff: { 77: { role: "editor" } } }, savedAt });
  db.leads.push({ leadId: "lead_old", telegramId: 5, customerName: "Old", serviceType: "POS", projectDescription: "x", status: "won", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" });
  db.users.push({ telegramId: 5, firstName: "Old", preferredLanguage: "oromo", firstSeen: new Date(), lastSeen: new Date() });

  // A question arrives on a new host before the database has answered.
  createInquiry({ type: "question", telegramId: 6, message: "Sent early" });
  assert.strictEqual(await connectDB(), true);

  assert.strictEqual(getAllServices()[0].id, "srv_stored");
  assert.deepStrictEqual(getAllInquiries().map((i) => i.message).sort(), ["Earlier", "Sent early"]);
  assert.strictEqual(leads.getLeadById("lead_old").status, "won");
  assert.strictEqual(getUserLanguage(5), "oromo");
  assert.strictEqual(getAllUsers().length, 1);
  assert.strictEqual(getUserRole(77), "editor");
  pass("A new host with an empty disk loads the stored content, and keeps early messages");

  assert.strictEqual(getConfig().company.phone, "+251911111111");
  assert.strictEqual(getConfig().company.name, "Ariiti Tech");
  pass("The company profile saved by the previous version is imported");

  updateService("srv_stored", { name: "Changed service" });
  await updateCompanyProfile({ location: "Adama" });
  await flushPendingWrites();
  assert.strictEqual(db.content.get("services").value[0].name, "Changed service");
  assert.strictEqual(db.content.get("business_config").value.company.location, "Adama");
  pass("Changes in the admin panel are saved to the database");

  const lead = await leads.createLead({ telegramId: 6, customerName: "New", serviceType: "POS", projectDescription: "Shop", contactInfo: "@new" });
  assert.ok(db.leads.some((l) => l.leadId === lead.leadId));
  leads.recordLeadReply(lead.leadId, "Hello", 1);
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.strictEqual(db.leads.find((l) => l.leadId === lead.leadId).replies.length, 1);
  pass("Service requests, status changes and replies are saved to the database");

  db.failWrites = true;
  updateService("srv_stored", { name: "Offline change" });
  const offlineLead = await leads.createLead({ telegramId: 6, customerName: "Offline", serviceType: "POS", projectDescription: "x", contactInfo: "@o" });
  await flushPendingWrites();
  assert.strictEqual(getAllServices()[0].name, "Offline change");
  db.failWrites = false;
  await syncCollectionsWithDB();
  await leads.syncLeadsWithDB();
  await flushPendingWrites();
  assert.strictEqual(db.content.get("services").value[0].name, "Offline change");
  assert.ok(db.leads.some((l) => l.leadId === offlineLead.leadId));
  pass("Changes made while the database is unreachable are sent after it returns");

  console.log("\nAll database sync tests passed (with a stand-in for MongoDB).");
  process.exit(0);
})().catch((err) => {
  console.error("\nTEST FAILED:", err);
  process.exit(1);
});
