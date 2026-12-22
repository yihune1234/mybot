const mongoose = require("mongoose");

/**
 * One document per managed collection (services, projects, announcements, ...).
 * `savedAt` is set by the bot and decides which copy is newer during sync.
 */
const ContentCollectionSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, index: true },
    value: { type: mongoose.Schema.Types.Mixed, default: null },
    savedAt: { type: Number, default: 0 },
  },
  { timestamps: true, minimize: false }
);

module.exports = mongoose.model("ContentCollection", ContentCollectionSchema);
