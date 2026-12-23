const { getAllLeads, LEAD_STATUSES } = require("./leadService");
const { getAllInquiries } = require("./inquiryService");

const DAY_MS = 24 * 60 * 60 * 1000;
const age = (item) => Date.now() - new Date(item.createdAt || 0).getTime();
/** When the customer last wrote: a new message on an old request has not waited long. */
const waitingSince = (item) => (item.awaitingStaff && item.replies?.length ? item.replies[item.replies.length - 1].sentAt : item.createdAt);
const isOverdue = (item) => isWaiting(item) && Date.now() - new Date(waitingSince(item) || 0).getTime() > DAY_MS;
const isWaiting = (item) => item.awaitingStaff || (item.status || "new") === "new";

/** Figures for the business overview. Everything is counted from stored requests. */
function getBusinessReport() {
  const leads = getAllLeads();
  const inquiries = getAllInquiries();
  const count = (list, test) => list.filter(test).length;

  const services = new Map();
  for (const lead of leads) {
    if (age(lead) <= 90 * DAY_MS) services.set(lead.serviceType, (services.get(lead.serviceType) || 0) + 1);
  }
  const won = count(leads, (lead) => lead.status === "won");
  const lost = count(leads, (lead) => lead.status === "lost");
  return {
    total: leads.length,
    last7: count(leads, (lead) => age(lead) <= 7 * DAY_MS),
    last30: count(leads, (lead) => age(lead) <= 30 * DAY_MS),
    stages: Object.fromEntries(LEAD_STATUSES.map((status) => [status, count(leads, (lead) => (lead.status || "new") === status)])),
    winRate: won + lost ? Math.round((won / (won + lost)) * 100) : null,
    topServices: [...services].sort((a, b) => b[1] - a[1]).slice(0, 5),
    waiting: count([...leads, ...inquiries], isWaiting),
    overdue: count([...leads, ...inquiries], isOverdue),
    inquiries30: count(inquiries, (item) => age(item) <= 30 * DAY_MS),
  };
}

/** Spreadsheets run a cell that starts with one of these as a formula, so it gets a quote mark. */
function csvCell(value) {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, "\"\"")}"`;
}

const CSV_COLUMNS = [
  ["Reference", (lead) => lead.leadId],
  ["Received (UTC)", (lead) => String(lead.createdAt || "").slice(0, 16).replace("T", " ")],
  ["Status", (lead) => lead.status || "new"],
  ["Customer", (lead) => lead.customerName],
  ["Telegram", (lead) => (lead.username ? `@${lead.username}` : lead.telegramId)],
  ["Contact", (lead) => lead.contactInfo],
  ["Service", (lead) => lead.serviceType],
  ["Business type", (lead) => lead.businessType],
  ["Requirements", (lead) => lead.projectDescription],
  ["Timeline or budget", (lead) => lead.budgetTimeline],
  ["Messages", (lead) => (lead.replies || []).length],
];

/** All service requests as a file for Excel. The first character lets Excel read Amharic. */
function getLeadsCSV() {
  const rows = [CSV_COLUMNS.map(([title]) => title), ...getAllLeads().map((lead) => CSV_COLUMNS.map(([, read]) => read(lead)))];
  return Buffer.from(`\ufeff${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`, "utf8");
}

module.exports = { getBusinessReport, getLeadsCSV };
