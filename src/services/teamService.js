const { createCollection } = require("./contentStore");
const { TEAM_FILE } = require("../utils/constants");
const { FOUNDERS, FOUNDER_TITLE } = require("../config/companyDefaults");

/**
 * The two founders come from the company defaults, not from stored content.
 * Their shared title and equal standing therefore cannot be changed by an edit
 * in the admin panel. Administrators manage the other team members.
 */
const store = createCollection("team", TEAM_FILE, []);

function getFounders() {
  return FOUNDERS.map((founder) => ({ ...founder, role: FOUNDER_TITLE }));
}

const getAllTeam = () => store.get();
const getActiveTeam = () => getAllTeam().filter((member) => member.isActive !== false);
const getTeamMemberById = (id) => getAllTeam().find((member) => member.id === id) || null;

function addTeamMember({ name, role, bio = "", isActive = true }) {
  const member = { id: `team_${Date.now()}`, name, role, bio, isActive };
  store.set([...getAllTeam(), member]);
  return member;
}

function updateTeamMember(id, updates) {
  const list = getAllTeam();
  const index = list.findIndex((member) => member.id === id);
  if (index === -1) return null;
  list[index] = { ...list[index], ...updates, id };
  store.set(list);
  return list[index];
}

function toggleTeamMember(id) {
  const member = getTeamMemberById(id);
  return member ? updateTeamMember(id, { isActive: member.isActive === false }) : null;
}

function deleteTeamMember(id) {
  const list = getAllTeam();
  const remaining = list.filter((member) => member.id !== id);
  if (remaining.length === list.length) return false;
  store.set(remaining);
  return true;
}

module.exports = {
  getFounders,
  getAllTeam,
  getActiveTeam,
  getTeamMemberById,
  addTeamMember,
  updateTeamMember,
  toggleTeamMember,
  deleteTeamMember,
};
