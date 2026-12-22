const { isHttpUrl } = require("../utils/helpers");
const { telegramUrl } = require("../utils/uiComponents");
const { SERVICE_CATEGORIES, FOUNDERS } = require("../config/companyDefaults");
const services = require("../services/serviceCatalogService");
const products = require("../services/productCatalogService");
const portfolio = require("../services/portfolioService");
const team = require("../services/teamService");
const announcements = require("../services/announcementService");

/**
 * What administrators can manage, described as data. The panel, the add form
 * and the edit form are all built from these definitions.
 *
 * Field types: text, lines (one entry per line), number, integer, url, email,
 * phone, telegram, choice. Optional fields can be left empty.
 */
const CONTENT_TYPES = {
  srv: {
    title: "Services",
    singular: "service",
    nav: "services",
    permission: "manage_content",
    list: services.getAllServices,
    find: services.getServiceById,
    add: (values) => services.addService({ ...values, isActive: false }),
    update: services.updateService,
    toggle: services.toggleServiceStatus,
    remove: services.deleteService,
    fields: [
      { key: "name", label: "Name", max: 60 },
      { key: "category", label: "Category", type: "choice", choices: SERVICE_CATEGORIES },
      { key: "description", label: "Description", max: 1000 },
      { key: "features", label: "Included features", type: "lines", optional: true, max: 1000 },
      { key: "startingPrice", label: "Starting price in USD", type: "number", optional: true, empty: "On request" },
      { key: "estimatedDays", label: "Estimated days", type: "integer", optional: true },
    ],
  },
  prod: {
    title: "Digital Products",
    singular: "product",
    nav: "products",
    permission: "manage_content",
    list: products.getAllProducts,
    find: products.getProductById,
    add: (values) => products.addProduct({ ...values, isActive: false }),
    update: products.updateProduct,
    toggle: products.toggleProductStatus,
    remove: products.deleteProduct,
    fields: [
      { key: "name", label: "Name", max: 60 },
      { key: "category", label: "Category", max: 60 },
      { key: "description", label: "Description", max: 1000 },
      { key: "features", label: "Included features", type: "lines", optional: true, max: 1000 },
      { key: "pricing", label: "Pricing", optional: true, max: 100, empty: "On request" },
      { key: "demoUrl", label: "Product link", type: "url", optional: true },
    ],
  },
  port: {
    title: "Projects",
    singular: "project",
    nav: "portfolio",
    permission: "manage_content",
    list: portfolio.getAllPortfolio,
    find: portfolio.getPortfolioById,
    add: (values) => portfolio.addPortfolioProject({ ...values, isActive: false }),
    update: portfolio.updatePortfolioProject,
    toggle: portfolio.togglePortfolioStatus,
    remove: portfolio.deletePortfolioProject,
    fields: [
      { key: "title", label: "Title", max: 60 },
      { key: "category", label: "Category", max: 60 },
      { key: "description", label: "Description", max: 1200 },
      { key: "techStack", label: "Technology", optional: true, max: 200 },
      { key: "liveUrl", label: "Project link", type: "url", optional: true },
      { key: "githubUrl", label: "GitHub link", type: "url", optional: true },
    ],
  },
  team: {
    title: "Team Members",
    singular: "team member",
    nav: "team",
    permission: "manage_content",
    list: team.getAllTeam,
    find: team.getTeamMemberById,
    add: (values) => team.addTeamMember({ ...values, isActive: false }),
    update: team.updateTeamMember,
    toggle: team.toggleTeamMember,
    remove: team.deleteTeamMember,
    note: "The two Co-Founders and Co-CEOs are always shown first, with the same title. This list holds the other team members.",
    fields: [
      {
        key: "name",
        label: "Full name",
        max: 80,
        check: (value) =>
          FOUNDERS.some((founder) => founder.name.toLowerCase() === value.toLowerCase())
            ? "The Co-CEOs are already shown at the top of the team page."
            : null,
      },
      { key: "role", label: "Position", max: 100 },
      { key: "bio", label: "Short profile", optional: true, max: 400 },
    ],
  },
  ann: {
    title: "Announcements",
    singular: "announcement",
    nav: "announcements",
    permission: "manage_announcements",
    list: announcements.getAllAnnouncements,
    find: announcements.getAnnouncementById,
    add: announcements.addAnnouncement,
    update: announcements.updateAnnouncement,
    toggle: announcements.toggleAnnouncement,
    remove: announcements.deleteAnnouncement,
    fields: [
      { key: "type", label: "Type", type: "choice", choices: announcements.ANNOUNCEMENT_TYPES },
      { key: "title", label: "Title", max: 100 },
      { key: "body", label: "Text", max: 2500, hint: "Write *bold* or _italic_ to format words." },
      { key: "link", label: "Link", type: "url", optional: true },
    ],
  },
};

const text = (key, label, max, more = {}) => ({ key, label, max, optional: true, ...more });

/** Company information, grouped as it is shown in the panel. */
const PROFILE_FIELDS = [
  text("phone", "Phone", 40, { type: "phone" }),
  text("email", "Email", 100, { type: "email" }),
  text("telegramContact", "Telegram contact", 60, { type: "telegram" }),
  text("telegram", "Official channel", 60, { type: "telegram" }),
  text("website", "Website", 200, { type: "url" }),
  text("location", "Location", 150),
  text("operatingHours", "Working hours", 100),
  text("brandMessage", "Brand message", 150),
  ...[["about", "Background"], ["vision", "Vision"], ["mission", "Mission"], ["values", "Values"]].flatMap(([key, label]) => [
    text(key, `${label} (English)`, 700, { optional: false }),
    text(`${key}Or`, `${label} (Afaan Oromoo)`, 700),
    text(`${key}Am`, `${label} (Amharic)`, 700),
  ]),
];
for (const field of PROFILE_FIELDS) if (field.key.startsWith("values")) field.hint = "Write one value per line.";

const getProfileField = (key) => PROFILE_FIELDS.find((field) => field.key === key) || null;

const CHECKS = {
  url: (value) => (isHttpUrl(value) ? null : "Please send a full link that starts with https://."),
  email: (value) => (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value) ? null : "Please send a valid email address."),
  phone: (value) =>
    /^\+?[\d\s().-]+$/.test(value) && value.replace(/\D/g, "").length >= 7
      ? null
      : "Please send a valid phone number, for example +251 9XX XXX XXX.",
  telegram: (value) => (telegramUrl(value) ? null : "Please send a Telegram name such as @username."),
};

/** Check typed input for one field. Returns { value } or { error }. */
function parseField(field, input) {
  const value = String(input || "").trim();
  if (!value) return field.optional ? { value: emptyValue(field) } : { error: "This field cannot be empty." };

  const max = field.max || 300;
  if (value.length > max) return { error: `This text has ${value.length} characters. The limit is ${max}.` };

  if (field.type === "choice") {
    const choice = field.choices.find((option) => option.toLowerCase() === value.toLowerCase());
    return choice ? { value: choice } : { error: "Please use one of the buttons." };
  }
  if (field.type === "number" || field.type === "integer") {
    const number = Number(value.replace(/[$,\s]/g, ""));
    const valid = Number.isFinite(number) && number > 0 && (field.type === "number" || Number.isInteger(number));
    return valid ? { value: number } : { error: "Please send a number greater than zero, for example 500." };
  }
  if (field.type === "lines") {
    return { value: value.split("\n").map((line) => line.replace(/^[-•*]\s*/, "").trim()).filter(Boolean) };
  }
  const error = CHECKS[field.type]?.(value) || field.check?.(value);
  return error ? { error } : { value };
}

function emptyValue(field) {
  if (field.type === "lines") return [];
  return field.type === "number" || field.type === "integer" ? null : "";
}

/** A stored value as text, for the panel. */
function displayValue(field, value) {
  if (Array.isArray(value)) return value.length ? value.map((line) => `- ${line}`).join("\n") : "None";
  if (value === null || value === undefined || value === "") return field.empty || "Not set";
  return String(value);
}

module.exports = { CONTENT_TYPES, PROFILE_FIELDS, getProfileField, parseField, emptyValue, displayValue };
