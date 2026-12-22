const { createCollection } = require("./contentStore");
const logger = require("../utils/logger");
const { ROLES_FILE, ROLE_ADMIN, ROLE_EDITOR, ROLE_SUPPORT, ROLE_CUSTOMER } = require("../utils/constants");

/** What each role may do. Defined in code, so a stored file cannot widen access. */
const ROLE_PERMISSIONS = {
  [ROLE_ADMIN]: [
    "view_dashboard",
    "manage_content",
    "manage_company",
    "manage_announcements",
    "manage_inquiries",
    "manage_settings",
    "manage_admins",
    "manage_users",
    "broadcast",
    "view_logs",
  ],
  [ROLE_EDITOR]: ["view_dashboard", "manage_content", "manage_company", "manage_announcements"],
  [ROLE_SUPPORT]: ["view_dashboard", "manage_inquiries"],
  [ROLE_CUSTOMER]: [],
};

const ROLE_LABELS = {
  [ROLE_ADMIN]: "Administrator",
  [ROLE_EDITOR]: "Content editor",
  [ROLE_SUPPORT]: "Support agent",
  [ROLE_CUSTOMER]: "Customer",
};

const STAFF_ROLES = [ROLE_ADMIN, ROLE_EDITOR, ROLE_SUPPORT];

const DEFAULT_ROLES = {
  adminIds: [7458921957],
  primaryAdminId: 7458921957,
  staff: {},
};

const store = createCollection("roles", ROLES_FILE, DEFAULT_ROLES, {
  normalize: (data) => ({
    adminIds: Array.isArray(data?.adminIds) ? data.adminIds.map(Number) : [],
    primaryAdminId: data?.primaryAdminId || null,
    staff: data?.staff || {},
  }),
});

/** ADMIN_CHAT_ID accepts one Telegram user ID or several separated by commas. */
function getEnvAdminIds() {
  return String(process.env.ADMIN_CHAT_ID || "")
    .split(",")
    .map((id) => Number(id.trim()))
    .filter((id) => Number.isSafeInteger(id) && id > 0);
}

function getAdminIds() {
  return [...new Set([...store.get().adminIds, ...getEnvAdminIds()])];
}

function isPrimaryAdmin(userId) {
  const id = Number(userId);
  return id === Number(store.get().primaryAdminId) || getEnvAdminIds().includes(id);
}

function getUserRole(userId) {
  const id = Number(userId);
  if (!id) return ROLE_CUSTOMER;
  if (getAdminIds().includes(id)) return ROLE_ADMIN;
  return store.get().staff[id]?.role || ROLE_CUSTOMER;
}

function isAdmin(userId) {
  return getUserRole(userId) === ROLE_ADMIN;
}

/** Anyone with a role that opens the admin panel. */
function isStaff(userId) {
  return getUserRole(userId) !== ROLE_CUSTOMER;
}

function isCustomer(userId) {
  return !isStaff(userId);
}

function hasPermission(userId, permission) {
  return (ROLE_PERMISSIONS[getUserRole(userId)] || []).includes(permission);
}

function getAllStaff() {
  const staff = store.get().staff;
  return [
    ...getAdminIds().map((id) => ({ id, role: ROLE_ADMIN, isPrimary: isPrimaryAdmin(id) })),
    ...Object.entries(staff)
      .filter(([id]) => !getAdminIds().includes(Number(id)))
      .map(([id, entry]) => ({ id: Number(id), role: entry.role, isPrimary: false })),
  ];
}

function getStaffIdsWithPermission(permission) {
  return getAllStaff()
    .map((member) => member.id)
    .filter((id) => hasPermission(id, permission));
}

function requireAccessManager(actorId) {
  if (!hasPermission(actorId, "manage_admins")) {
    throw new Error("Only an administrator can manage admin access.");
  }
}

function setStaffRole(targetId, role, actorId) {
  requireAccessManager(actorId);
  const id = Number(targetId);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error("That is not a valid Telegram user ID.");
  if (!STAFF_ROLES.includes(role)) throw new Error("That role does not exist.");
  if (isPrimaryAdmin(id) && role !== ROLE_ADMIN) {
    throw new Error("The primary administrator account cannot be changed.");
  }

  const data = store.get();
  data.adminIds = data.adminIds.filter((existing) => existing !== id);
  delete data.staff[id];
  if (role === ROLE_ADMIN) data.adminIds.push(id);
  else data.staff[id] = { role, addedBy: Number(actorId), addedAt: new Date().toISOString() };
  store.set(data);
  logger.info(`Role of user ${id} set to ${role} by ${actorId}`);
  return true;
}

function removeStaff(targetId, actorId) {
  requireAccessManager(actorId);
  const id = Number(targetId);
  if (isPrimaryAdmin(id)) throw new Error("The primary administrator account cannot be removed.");
  if (id === Number(actorId)) throw new Error("You cannot remove your own access.");

  const data = store.get();
  data.adminIds = data.adminIds.filter((existing) => existing !== id);
  delete data.staff[id];
  store.set(data);
  logger.info(`Admin access of user ${id} removed by ${actorId}`);
  return true;
}

const addAdmin = (newAdminId, actorId) => setStaffRole(newAdminId, ROLE_ADMIN, actorId);
const removeAdmin = removeStaff;

module.exports = {
  ROLE_LABELS,
  STAFF_ROLES,
  getAdminIds,
  getAllStaff,
  getStaffIdsWithPermission,
  isAdmin,
  isStaff,
  isCustomer,
  isPrimaryAdmin,
  getUserRole,
  hasPermission,
  setStaffRole,
  removeStaff,
  addAdmin,
  removeAdmin,
};
