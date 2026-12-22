const logger = require("../utils/logger");
const { getAllStaff, hasPermission, isStaff } = require("./rbacService");

/** Commands in Telegram's own menu. Staff commands are shown only to staff. */
const PUBLIC_COMMANDS = {
  en: [
    ["start", "Open the main menu"],
    ["about", "About Ariiti Tech"],
    ["services", "Our services"],
    ["projects", "Our projects"],
    ["team", "Our team"],
    ["contact", "Contact details"],
    ["support", "Ask a question or share feedback"],
    ["quote", "Request a service"],
    ["announcements", "Updates and opportunities"],
    ["language", "Change the language"],
    ["help", "Show the available commands"],
  ],
  am: [
    ["start", "ዋና ማውጫ"],
    ["about", "ስለ አሪቲ ቴክ"],
    ["services", "አገልግሎቶቻችን"],
    ["projects", "ፕሮጀክቶቻችን"],
    ["team", "ቡድናችን"],
    ["contact", "የመገኛ መረጃ"],
    ["support", "ጥያቄ ወይም አስተያየት ይላኩ"],
    ["quote", "አገልግሎት ይጠይቁ"],
    ["announcements", "ማስታወቂያዎች እና ዕድሎች"],
    ["language", "ቋንቋ ይቀይሩ"],
    ["help", "ያሉትን ትዕዛዞች ያሳዩ"],
  ],
  om: [
    ["start", "Baafata guddaa bani"],
    ["about", "Waa'ee Ariiti Tech"],
    ["services", "Tajaajila keenya"],
    ["projects", "Pirojektoota keenya"],
    ["team", "Garee keenya"],
    ["contact", "Odeeffannoo quunnamtii"],
    ["support", "Gaaffii ykn yaada ergi"],
    ["quote", "Tajaajila gaafadhu"],
    ["announcements", "Beeksisaa fi carraawwan"],
    ["language", "Afaan jijjiiri"],
    ["help", "Ajajoota jiran agarsiisi"],
  ],
};

const STAFF_COMMANDS = [
  ["admin", "Open the admin panel", "view_dashboard"],
  ["users", "List registered users", "manage_users"],
  ["statsall", "Usage summary", "manage_users"],
  ["broadcast", "Send a message to all users", "broadcast"],
  ["logs", "Recent activity", "view_logs"],
];

const toCommands = (list) => list.map(([command, description]) => ({ command, description }));

/** Give one person the menu that matches their current role. */
async function applyCommandsForUser(bot, userId) {
  const scope = JSON.stringify({ type: "chat", chat_id: userId });
  try {
    if (isStaff(userId)) {
      const allowed = STAFF_COMMANDS.filter(([, , permission]) => hasPermission(userId, permission));
      await bot.setMyCommands(toCommands([...PUBLIC_COMMANDS.en, ...allowed]), { scope });
    } else {
      await bot.deleteMyCommands({ scope });
    }
  } catch (err) {
    // Telegram refuses this until the person has started the bot.
    logger.debug(`Command menu for ${userId} not updated: ${err.message}`);
  }
}

async function registerCommands(bot) {
  await bot.setMyCommands(toCommands(PUBLIC_COMMANDS.en));
  for (const code of ["am", "om"]) {
    await bot.setMyCommands(toCommands(PUBLIC_COMMANDS[code]), { language_code: code });
  }
  for (const member of getAllStaff()) await applyCommandsForUser(bot, member.id);
}

module.exports = { registerCommands, applyCommandsForUser, PUBLIC_COMMANDS, STAFF_COMMANDS };
