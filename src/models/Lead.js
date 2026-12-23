const mongoose = require("mongoose");

const LeadSchema = new mongoose.Schema(
  {
    leadId: {
      type: String,
      unique: true,
      index: true
    },
    telegramId: {
      type: Number,
      required: true,
      index: true
    },
    customerName: {
      type: String,
      default: "Customer"
    },
    username: {
      type: String,
      default: null
    },
    serviceId: {
      type: String,
      default: null
    },
    lang: {
      type: String,
      default: "english"
    },
    replies: {
      type: [mongoose.Schema.Types.Mixed],
      default: []
    },
    serviceType: {
      type: String,
      required: true
    },
    businessType: {
      type: String,
      default: ""
    },
    awaitingStaff: {
      type: Boolean,
      default: false
    },
    projectDescription: {
      type: String,
      default: ""
    },
    budgetTimeline: {
      type: String,
      default: ""
    },
    contactInfo: {
      type: String,
      default: ""
    },
    quoteEstimate: {
      type: Number,
      default: null
    },
    currency: {
      type: String,
      default: "USD"
    },
    status: {
      type: String,
      enum: ["new", "contacted", "qualified", "proposal", "won", "lost"],
      default: "new",
      index: true
    },
    notes: {
      type: String,
      default: ""
    }
  },
  {
    timestamps: true
  }
);

module.exports = mongoose.model("Lead", LeadSchema);
