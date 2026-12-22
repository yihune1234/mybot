const { getOperatingMode, setOperatingMode } = require("./businessConfigService");
const { isAIEnabled } = require("./aiService");
const { MODE_RULE_BASED, MODE_HYBRID, MODE_AI_ENHANCED } = require("../utils/constants");

function getCurrentMode() {
  return getOperatingMode();
}

function changeMode(mode) {
  return setOperatingMode(mode);
}

function isRuleBasedOnly() {
  return getCurrentMode() === MODE_RULE_BASED;
}

function isHybrid() {
  return getCurrentMode() === MODE_HYBRID;
}

function isAIEnhanced() {
  return getCurrentMode() === MODE_AI_ENHANCED;
}

/** AI answers only when the operating mode allows it and an API key is set. */
function shouldAttemptAI() {
  return !isRuleBasedOnly() && isAIEnabled();
}

function getModeDisplay(mode) {
  const current = mode || getCurrentMode();
  switch (current) {
    case MODE_RULE_BASED:
      return "Rule-based only";
    case MODE_HYBRID:
      return "Hybrid (AI when no topic matches)";
    case MODE_AI_ENHANCED:
      return "AI-enhanced";
    default:
      return current;
  }
}

module.exports = {
  getCurrentMode,
  changeMode,
  isRuleBasedOnly,
  isHybrid,
  isAIEnhanced,
  shouldAttemptAI,
  getModeDisplay,
};
