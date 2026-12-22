const mongoose = require("mongoose");

/**
 * Company profile as stored by earlier versions of the bot. It is only read,
 * once, to import those values. Current content lives in ContentCollection.
 */
const BusinessConfigSchema = new mongoose.Schema(
  {
    key: { type: String, unique: true, index: true },
    company: { type: mongoose.Schema.Types.Mixed, default: null },
    operatingMode: { type: String, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model("BusinessConfig", BusinessConfigSchema);
