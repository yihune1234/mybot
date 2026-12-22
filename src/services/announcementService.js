const { createCollection } = require("./contentStore");
const { ANNOUNCEMENTS_FILE } = require("../utils/constants");

const ANNOUNCEMENT_TYPES = ["update", "opportunity"];

const store = createCollection("announcements", ANNOUNCEMENTS_FILE, []);

const getAllAnnouncements = () => store.get();
const getAnnouncementById = (id) => getAllAnnouncements().find((item) => item.id === id) || null;

function getPublishedAnnouncements() {
  return getAllAnnouncements()
    .filter((item) => item.isActive)
    .sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt)));
}

/** New announcements start as drafts, so they can be checked before customers see them. */
function addAnnouncement({ title, body, type = "update", link = "" }) {
  const item = {
    id: `ann_${Date.now()}`,
    title,
    body,
    type: ANNOUNCEMENT_TYPES.includes(type) ? type : "update",
    link,
    isActive: false,
    publishedAt: null,
    createdAt: new Date().toISOString(),
  };
  store.set([item, ...getAllAnnouncements()]);
  return item;
}

function updateAnnouncement(id, updates) {
  const list = getAllAnnouncements();
  const index = list.findIndex((item) => item.id === id);
  if (index === -1) return null;
  list[index] = { ...list[index], ...updates, id };
  store.set(list);
  return list[index];
}

function toggleAnnouncement(id) {
  const item = getAnnouncementById(id);
  if (!item) return null;
  return updateAnnouncement(id, {
    isActive: !item.isActive,
    publishedAt: item.publishedAt || new Date().toISOString(),
  });
}

function deleteAnnouncement(id) {
  const list = getAllAnnouncements();
  const remaining = list.filter((item) => item.id !== id);
  if (remaining.length === list.length) return false;
  store.set(remaining);
  return true;
}

module.exports = {
  ANNOUNCEMENT_TYPES,
  getAllAnnouncements,
  getAnnouncementById,
  getPublishedAnnouncements,
  addAnnouncement,
  updateAnnouncement,
  toggleAnnouncement,
  deleteAnnouncement,
};
