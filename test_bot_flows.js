const { createFakeBot, buttonsOf, actionsOf, DATA_DIR } = require("./test_support");
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const { handleMessage, setBotUsername, parseCommand } = require("./src/handlers/messageHandler");
const { handleCallback } = require("./src/handlers/callbackHandler");
const { COMMANDS } = require("./src/handlers/adminCommandHandler");
const { ROUTES } = require("./src/handlers/businessAdminHandler");
const { init: initNotifier } = require("./src/services/adminNotifier");
const { setStaffRole, removeStaff, hasPermission, getUserRole } = require("./src/services/rbacService");
const { getUserState } = require("./src/services/memoryService");
const { getAllLeads } = require("./src/services/leadService");
const { getAllInquiries } = require("./src/services/inquiryService");
const { getAllServices, getActiveServices } = require("./src/services/serviceCatalogService");
const { getConfig, normalizeConfig } = require("./src/services/businessConfigService");
const { getPublishedAnnouncements, getAllAnnouncements } = require("./src/services/announcementService");
const { getAllTeam } = require("./src/services/teamService");
const { blockUser, isBlocked } = require("./src/services/blockService");
const { FOUNDER_TITLE } = require("./src/config/companyDefaults");
const { enableBanners } = require("./src/services/bannerService");
const { PUBLIC_COMMANDS, STAFF_COMMANDS } = require("./src/services/commandMenuService");

const ADMIN = 7458921957;
const EDITOR = 5550001;
const SUPPORT = 5550002;
const NAME = "Abebe <b> & _Co_ *";

const bot = createFakeBot();
initNotifier(bot);
setBotUsername("AriitiTechBot");

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
const isMultiUserMessage = (message, userId) => message.chatId === userId;

/** The rate limit is real, so tests spread their messages over many moments. */
let clock = Date.now();
const realNow = Date.now;
Date.now = () => clock;
const passTime = (ms) => { clock += ms; };

async function say(userId, text, extra = {}) {
  passTime(1000);
  bot.sent.length = 0;
  await handleMessage(
    { from: { id: userId, first_name: NAME, username: `user_${userId}`, language_code: "en" }, chat: { id: userId, type: "private" }, message_id: 1, text, ...extra },
    bot
  );
  await tick();
  return bot.sent.filter((m) => isMultiUserMessage(m, extra.chat?.id || userId));
}

async function press(userId, data, chat = { id: userId, type: "private" }) {
  passTime(1000);
  bot.sent.length = 0;
  bot.answers.length = 0;
  await handleCallback(
    { id: "cb", data, from: { id: userId, first_name: NAME, username: `user_${userId}`, language_code: "en" }, message: { message_id: 7, chat } },
    bot
  );
  await tick();
  assert.strictEqual(bot.answers.length, 1, `Button ${data} must be answered once`);
  return bot.sent.filter((m) => isMultiUserMessage(m, userId));
}

const last = (messages) => messages[messages.length - 1];
const isLeavable = (message) => actionsOf(message).some((a) => ["main_menu", "form_cancel", "quote_cancel", "admin_nav_main", "admin_cancel"].includes(a)) ||
  buttonsOf(message).some((b) => ["Keep", "Back"].includes(b.text));

const results = [];
async function test(name, run) {
  await run();
  results.push(name);
  console.log(`PASS  ${name}`);
}

/** Press every button that can be reached, starting from one button. */
async function crawl(userId, start, skip = () => false) {
  const seen = new Map();
  const queue = [start];
  while (queue.length) {
    const action = queue.shift();
    if (seen.has(action) || skip(action)) continue;
    const messages = await press(userId, action);
    assert.ok(messages.length, `Button ${action} gave no response`);
    const screen = last(messages);
    assert.strictEqual(screen.type, "edit", `Button ${action} was not recognised`);
    if (!action.startsWith("lang_switch")) assert.ok(isLeavable(screen), `No way back from ${action}`);
    seen.set(action, screen);
    queue.push(...actionsOf(screen).filter((a) => !seen.has(a)));
  }
  return seen;
}

(async () => {
  await test("First contact asks for a language, then shows the welcome message", async () => {
    const [first] = await say(101, "/start");
    assert.ok(actionsOf(first).includes("lang_switch_oromo"));
    assert.ok(last(await say(101, "hello")).text.includes("language"));
    const home = last(await press(101, "lang_switch_english"));
    assert.ok(home.text.includes("official digital communication channel of Ariiti Tech"));
    assert.deepStrictEqual(actionsOf(home), [
      "start_quote", "view_services", "view_portfolio", "view_about", "view_team", "view_support", "view_contact", "view_announcements",
      "view_requests", "main_menu", "switch_lang",
    ]);
  });

  await test("Every customer button works in English, Afaan Oromoo and Amharic", async () => {
    for (const [index, lang] of ["english", "oromo", "amharic"].entries()) {
      const userId = 200 + index;
      await press(userId, `lang_switch_${lang}`);
      const seen = await crawl(userId, "main_menu", (a) => a.startsWith("lang_switch"));
      assert.ok(seen.size > 40, `Only ${seen.size} buttons were reached`);
      assert.ok(![...seen.keys()].some((a) => a.startsWith("admin_")), "Customers must not see admin buttons");
    }
  });

  await test("Both Co-CEOs appear with the same title wherever leadership is shown", async () => {
    for (const action of ["view_about", "view_team"]) {
      const { text } = last(await press(101, action));
      for (const name of ["Yihune Belay", "Burka Darimo"]) {
        assert.ok(text.includes(`<b>${name}</b>\n${FOUNDER_TITLE.replace(/&/g, "&amp;")}`), `${name} in ${action}`);
      }
      assert.ok(text.includes("equal executive authority"));
    }
  });

  await test("Every command in the menu and in /help gives a response", async () => {
    const helpText = last(await say(101, "/help")).text;
    const documented = [...helpText.matchAll(/(?:^|[\n ])\/([a-z]+)/g)].map((m) => m[1]);
    const listed = PUBLIC_COMMANDS.en.map(([name]) => name);
    for (const command of new Set([...documented, ...listed, "menu", "home", "portfolio", "ping", "privacy", "remind", "weather", "stats"])) {
      const messages = await say(101, `/${command}`);
      assert.ok(messages.length, `/${command} gave no response`);
      assert.ok(!last(messages).text.includes("not available. Please use the menu"), `/${command} is unknown`);
    }
    for (const lang of ["am", "om"]) assert.deepStrictEqual(PUBLIC_COMMANDS[lang].map(([name]) => name), listed);
  });

  await test("Unknown commands, old buttons and commands for other bots are handled", async () => {
    for (const command of ["/nothing", "/constructor", "/__proto__"]) {
      const answer = last(await say(101, command));
      assert.ok(answer.text.includes("not available") && isLeavable(answer), command);
    }
    assert.ok(last(await press(101, "joke_old_button")).text.includes("Welcome to Ariiti Tech"));
    assert.ok(last(await press(101, "srv_view_missing")).text.includes("no longer available"));
    assert.ok(last(await say(101, "/services@AriitiTechBot")).text.includes("Our Services"));
    assert.strictEqual((await say(101, "/services@OtherBot")).length, 0);
    assert.ok(last(await say(101, "/start team")).text.includes("Our Team"));
    assert.deepStrictEqual(parseCommand("/remind 5min call"), { command: "remind", target: null, args: "5min call" });
  });

  await test("Groups: ordinary messages are ignored and forms need a private chat", async () => {
    const chat = { id: -900, type: "group" };
    assert.strictEqual((await say(101, "hello services", { chat })).length, 0);
    assert.ok(last(await say(101, "/services", { chat })).text.includes("Our Services"));
    assert.ok(last(await say(101, "/quote", { chat })).text.includes("private chat"));
    assert.ok(last(await say(ADMIN, "/admin", { chat })).text.includes("private chat"));
    await press(ADMIN, "admin_nav_leads", chat);
    assert.ok(bot.answers[0].text.includes("private chat") && !bot.sent.length);
  });

  await test("Service request: validation, review, one submission, staff alert", async () => {
    assert.ok(last(await press(101, "quote_service_srv_pos")).text.includes("Step 2 of 5"));
    await press(101, "quote_business_retail");
    assert.ok(last(await say(101, "abc")).text.includes("at least 5"));
    assert.ok(last(await say(101, "x".repeat(1501))).text.includes("too long"));
    assert.ok(last(await say(101, "", { text: undefined, sticker: {} })).text.includes("text message"));
    await say(101, "A POS for <3 shops & a café");
    await press(101, "quote_budget_skip");
    assert.ok(last(await say(101, "call me")).text.includes("not a valid"));
    const review = last(await say(101, "@my_shop_name"));
    assert.ok(review.text.includes("&lt;3 shops &amp; a café") && review.text.includes("@my_shop_name"));
    assert.strictEqual(getAllLeads().length, 0, "Nothing is saved before Submit");

    const confirmation = last(await press(101, "form_submit"));
    assert.ok(confirmation.text.includes("Request received"));
    assert.ok(bot.sent.some((m) => m.chatId === ADMIN && m.text.includes("New service request")));
    await press(101, "form_submit");
    assert.strictEqual(getAllLeads().length, 1, "A second tap must not send it again");
    const [lead] = getAllLeads();
    assert.ok(/^R-[A-Z0-9]{6}$/.test(lead.leadId) && confirmation.text.includes(lead.leadId));
    assert.deepStrictEqual([lead.serviceId, lead.businessType], ["srv_pos", "Shop or Supermarket"]);
  });

  await test("Service request: answers by button, and correcting one answer keeps the others", async () => {
    assert.ok(last(await press(105, "start_quote")).text.includes("Step 1 of 5"));
    await press(105, "quote_service_software");
    await say(105, "A small bakery");
    await say(105, "Online orders and stock");
    await press(105, "quote_time_quarter");
    let review = last(await press(105, "quote_contact_chat"));
    for (const text of ["A small bakery", "Within 3 months", "@user_105"]) assert.ok(review.text.includes(text), text);
    assert.ok(last(await press(105, "quote_edit_description")).text.includes("Step 3 of 5"));
    review = last(await say(105, "Online orders only"));
    assert.ok(review.text.includes("Online orders only") && review.text.includes("A small bakery") && actionsOf(review).includes("form_submit"));
    await press(105, "form_cancel");
    assert.ok(last(await press(105, "quote_edit_budget")).text.includes("Step") === false, "A closed form cannot be edited");
    assert.strictEqual(getAllLeads().length, 1);

    assert.ok(last(await press(105, "sol_view_restaurant")).text.includes("Restaurant"));
    await press(105, "quote_business_restaurant");
    assert.ok(last(await press(105, "quote_service_software")).text.includes("Step 3 of 5"), "The known business type is not asked again");
    await press(105, "form_cancel");
  });

  await test("Question and feedback: saved with a reference and sent to staff", async () => {
    for (const type of ["question", "feedback"]) {
      await press(101, `support_${type}`);
      await say(101, `My ${type} about <services>`);
      const confirmation = last(await press(101, "form_submit"));
      assert.ok(/<code>[QF]-[A-Z0-9]{6}<\/code>/.test(confirmation.text));
      assert.ok(bot.sent.some((m) => m.chatId === ADMIN && m.text.includes(`New ${type}`)));
    }
    assert.strictEqual(getAllInquiries().length, 2);
  });

  await test("Leaving a form by cancel, menu button or command closes it", async () => {
    for (const leave of [() => press(101, "form_cancel"), () => press(101, "view_about"), () => say(101, "/services"), () => say(101, "/cancel"), () => say(101, "Cancel")]) {
      await press(101, "support_question");
      assert.ok(getUserState(101).state);
      await leave();
      assert.strictEqual(getUserState(101).state, null);
    }
    assert.ok(!last(await say(101, "cancel")).text.includes("form was cancelled"), "Nothing is open, so nothing is cancelled");
    assert.ok(last(await say(101, "/cancel")).text.includes("nothing to cancel"));
  });

  await test("The hourly limit stops repeated submissions", async () => {
    for (let i = 0; i < 5; i++) {
      await press(102, "support_question");
      await say(102, `Question number ${i}`);
      await press(102, "form_submit");
    }
    assert.ok(last(await press(102, "support_question")).text.includes("in an hour"));
    passTime(61 * 60 * 1000);
    assert.ok(!last(await press(102, "support_question")).text.includes("in an hour"));
    await press(102, "form_cancel");
  });

  await test("Typed questions open the right section", async () => {
    await press(103, "lang_switch_english");
    const expected = {
      "hello": "official digital communication channel",
      "what services do you offer": "Our Services",
      "show me your products": "Digital Products",
      "show me your projects": "Our Projects",
      "who are the founders": "Our Team",
      "tell me about ariiti tech": "About Ariiti Tech",
      "how can I contact you": "Contact Us",
      "any news": "Announcements",
      "I have a question": "Customer Support",
      "the system is broken and I am very angry": "describe the problem",
      "are you a bot": "automated service",
      "I want to request a quote": "Service Request",
      "thank you": "",
      "qwzx plmk": "could not match",
      "which countries border ethiopia": "could not match",
      "I don't have internet": "could not match",
      "anouncements": "Are you looking for",
      "what do you do": "About Ariiti Tech",
      "this is terrible service": "describe the problem",
      "ስለ ኩባንያው": "About Ariiti Tech",
    };
    for (const [text, answer] of Object.entries(expected)) {
      const reply = last(await say(103, text));
      assert.ok(reply?.text.includes(answer), `"${text}" gave: ${reply?.text.slice(0, 120)}`);
      if (text.includes("quote")) await press(103, "form_cancel");
    }
  });

  await test("Media is refused politely, and too many messages are slowed down", async () => {
    assert.ok(last(await say(103, "", { text: undefined, voice: {} })).text.includes("only read text"));
    let warned = 0;
    let answered = 0;
    bot.sent.length = 0;
    for (let i = 0; i < 30; i++) {
      await handleMessage({ from: { id: 104, first_name: "Fast", language_code: "en" }, chat: { id: 104, type: "private" }, text: "/help" }, bot);
    }
    for (const m of bot.sent.filter((s) => s.chatId === 104)) m.text.includes("slow down") ? warned++ : answered++;
    assert.strictEqual(warned, 1);
    assert.strictEqual(answered, 20);
  });

  await test("Customers cannot use any admin command or button", async () => {
    for (const command of Object.keys(COMMANDS)) {
      assert.ok(last(await say(101, `/${command} 1`)).text.includes("not available"), `/${command}`);
    }
    for (const action of ["admin_nav_main", "admin_nav_leads", "admin_srv_delok_srv_pos", "admin_staff_role_admin_101", "admin_bc_send", "admin_unknown"]) {
      await press(101, action);
      assert.ok(bot.answers[0].text.includes("Access Denied") && bot.answers[0].show_alert);
      assert.strictEqual(bot.sent.length, 0);
    }
    assert.strictEqual(getUserRole(101), "customer");
    assert.throws(() => setStaffRole(101, "admin", 101));
  });

  setStaffRole(EDITOR, "editor", ADMIN);
  setStaffRole(SUPPORT, "support", ADMIN);
  for (const id of [ADMIN, EDITOR, SUPPORT]) await press(id, "lang_switch_english");

  let adminActions;
  await test("Every admin button works for an administrator", async () => {
    const skip = (a) => !a.startsWith("admin_") || /delok|_execute|_send|_export|restart|staff_role/.test(a);
    adminActions = await crawl(ADMIN, "admin_nav_main", skip);
    assert.ok(adminActions.size > 150, `Only ${adminActions.size} admin buttons were reached`);
    for (const command of Object.keys(COMMANDS)) assert.ok((await say(ADMIN, `/${command}`)).length, `/${command} gave no response`);
    for (const [command] of STAFF_COMMANDS) assert.ok(COMMANDS[command], `/${command} is in the staff menu`);
  });

  await test("Editors and support agents reach only their own sections", async () => {
    for (const userId of [EDITOR, SUPPORT]) {
      let allowed = 0;
      const sensitive = [
        "admin_srv_delok_missing", "admin_ann_sendok_missing", "admin_bc_send", "admin_reply_send", "admin_clear_logs_execute",
        "admin_restart_ok", `admin_staff_role_admin_${userId}`, `admin_staff_delok_${ADMIN}`,
      ];
      for (const action of [...adminActions.keys(), ...sensitive]) {
        const route = ROUTES.find(([pattern]) => pattern.test(action));
        const permission = typeof route[1] === "function" ? route[1](action.match(route[0])) : route[1];
        await press(userId, action);
        const denied = !!bot.answers[0].text?.includes("Access Denied");
        assert.strictEqual(denied, !hasPermission(userId, permission), `${action} for ${userId}`);
        if (denied) assert.strictEqual(bot.sent.length, 0, `${action} must show nothing`);
        else allowed++;
      }
      assert.ok(allowed > 5 && allowed < adminActions.size);
      const panel = last(await press(userId, "admin_nav_main"));
      for (const action of actionsOf(panel).filter((a) => a.startsWith("admin_"))) {
        await press(userId, action);
        assert.ok(!bot.answers[0].text, `The panel shows ${action} to a role that cannot use it`);
      }
      assert.ok(last(await say(userId, "/users")).text.includes("does not include"));
    }
    assert.ok(!last(await press(EDITOR, "admin_nav_main")).text.includes("New service requests"));
  });

  // The crawl changed content (hid sections and entries). Later tests start fresh.
  for (const [key, visible] of Object.entries(getConfig().menuVisibility)) if (!visible) await press(ADMIN, `admin_toggle_menu_${key}`);
  for (const service of getAllServices()) if (!service.isActive) await press(ADMIN, `admin_srv_toggle_${service.id}`);

  await test("Services: add as hidden, publish, edit with validation, delete after confirmation", async () => {
    await press(ADMIN, "admin_srv_add_prompt");
    assert.ok(last(await say(ADMIN, "x".repeat(61))).text.includes("limit is 60"));
    await say(ADMIN, "Test <Service>");
    assert.ok(last(await say(ADMIN, "Something else")).text.includes("buttons"));
    await press(ADMIN, "admin_choice_2");
    await say(ADMIN, "Description with & and _underscores_");
    await say(ADMIN, "- First\n- Second");
    assert.ok(last(await say(ADMIN, "free")).text.includes("greater than zero"));
    await press(ADMIN, "admin_skip");
    const detail = last(await press(ADMIN, "admin_skip"));
    assert.ok(detail.text.includes("Hidden") && detail.text.includes("On request"));

    const service = last(getAllServices());
    assert.deepStrictEqual([service.category, service.features, service.isActive], ["Business Automation", ["First", "Second"], false]);
    assert.ok(last(await press(101, `srv_view_${service.id}`)).text.includes("no longer available"), "Hidden services stay private");
    await press(ADMIN, `admin_srv_toggle_${service.id}`);
    assert.ok(last(await press(101, `srv_view_${service.id}`)).text.includes("Test &lt;Service&gt;"));

    await press(ADMIN, `admin_srv_field_4_${service.id}`);
    await say(ADMIN, "1,500");
    assert.ok(last(await press(101, `srv_view_${service.id}`)).text.includes("1,500 USD"));

    await press(ADMIN, `admin_srv_del_${service.id}`);
    assert.ok(getAllServices().includes(service) || getAllServices().some((s) => s.id === service.id), "Asking does not delete");
    await press(ADMIN, `admin_srv_delok_${service.id}`);
    assert.ok(!getAllServices().some((s) => s.id === service.id));
  });

  await test("Products, projects and team members can be added and published", async () => {
    const cases = {
      prod: { answers: ["Shop Kit", "Retail", "A ready system", null, "500 USD", "https://example.com/kit"], view: "view_products", name: "Shop Kit" },
      port: { answers: ["Client Portal", "Web", "A portal", null, null, null], view: "view_portfolio", name: "Client Portal" },
      team: { answers: ["Hana Tadesse", "Software Engineer", null], view: "view_team", name: "Hana Tadesse" },
    };
    for (const [kind, { answers, view, name }] of Object.entries(cases)) {
      let screen = last(await press(EDITOR, `admin_${kind}_add_prompt`));
      for (const answer of answers) screen = last(answer === null ? await press(EDITOR, "admin_skip") : await say(EDITOR, answer));
      const toggle = actionsOf(screen).find((a) => a.includes("_toggle_"));
      assert.ok(!last(await press(101, view)).text.includes(name), `${name} is hidden at first`);
      await press(EDITOR, toggle);
      assert.ok(last(await press(101, view)).text.includes(name), `${name} is visible after publishing`);
    }
    await press(EDITOR, "admin_team_add_prompt");
    assert.ok(last(await say(EDITOR, "burka darimo")).text.includes("already shown"));
    assert.strictEqual(getAllTeam().length, 1);
  });

  await test("Company information: validated, saved, and empty fields stay hidden", async () => {
    assert.ok(!last(await press(101, "view_contact")).text.includes("Email"));
    await press(EDITOR, "admin_edit_email");
    assert.ok(last(await say(EDITOR, "not an email")).text.includes("valid email"));
    await say(EDITOR, "hello@example.com");
    assert.ok(last(await press(101, "view_contact")).text.includes("hello@example.com"));
    await press(EDITOR, "admin_edit_email");
    await press(EDITOR, "admin_skip");
    assert.strictEqual(getConfig().company.email, "");
    await press(EDITOR, "admin_edit_mission");
    await press(EDITOR, "admin_skip");
    assert.ok(getConfig().company.mission, "The mission cannot be emptied");
    await press(EDITOR, "admin_edit_name");
    assert.strictEqual(getUserState(EDITOR).state, null, "The company name cannot be edited");
  });

  await test("Welcome message and links can be changed", async () => {
    await press(EDITOR, "admin_edit_welcome_en");
    await say(EDITOR, "*Welcome, {{name}}*\nThis is <Ariiti Tech> & team.");
    assert.ok(last(await press(101, "main_menu")).text.includes("&lt;Ariiti Tech&gt; &amp; team"));
    await press(EDITOR, "admin_add_social_prompt");
    assert.ok(last(await say(EDITOR, "LinkedIn\nlinkedin")).text.includes("full link"));
    await say(EDITOR, "LinkedIn\nhttps://www.linkedin.com/company/example");
    assert.ok(buttonsOf(last(await press(101, "view_channels"))).some((b) => b.text === "LinkedIn"));
    await press(EDITOR, `admin_link_delok_social_${getConfig().socialLinks.length - 1}`);
    assert.ok(!getConfig().socialLinks.some((l) => l.name === "LinkedIn"));
  });

  await test("Announcements: draft, publish, and send to all users who are not blocked", async () => {
    await press(ADMIN, "admin_ann_add_prompt");
    await press(ADMIN, "admin_choice_1");
    await say(ADMIN, "Internship & training");
    await say(ADMIN, "*Apply* before <Friday>.");
    await say(ADMIN, "https://example.com/apply");
    const [item] = getAllAnnouncements();
    assert.strictEqual(getPublishedAnnouncements().length, 0);
    assert.ok(last(await press(101, `ann_view_${item.id}`)).text.includes("no longer available"));
    await press(ADMIN, `admin_ann_toggle_${item.id}`);
    assert.ok(last(await press(101, `ann_view_${item.id}`)).text.includes("<b>Apply</b> before &lt;Friday&gt;"));

    assert.ok(last(await press(ADMIN, `admin_ann_send_${item.id}`)).text.includes("Recipients"));
    blockUser(102, "spam", ADMIN);
    bot.failFor.add(103);
    await press(ADMIN, `admin_ann_sendok_${item.id}`);
    assert.ok(last(await press(ADMIN, `admin_ann_sendok_${item.id}`)).text.includes("still being sent"));
    const delivered = [];
    const originalPush = bot.sent.push;
    bot.sent.push = function (m) { delivered.push(m); return originalPush.call(this, m); };
    await new Promise((resolve) => setTimeout(resolve, 1500));
    bot.sent.push = originalPush;
    const recipients = delivered.filter((m) => m.text.includes("Internship")).map((m) => m.chatId);
    assert.ok(!recipients.includes(102) && !recipients.includes(103));
    assert.ok(delivered.some((m) => m.text.includes("Not delivered: 1")));
    bot.failFor.clear();
  });

  await test("A message to all users needs a preview and one confirmation", async () => {
    const preview = last(await say(ADMIN, "/broadcast Office closed on *Friday*"));
    assert.ok(preview.text.includes("<b>Friday</b>") && actionsOf(preview).includes("admin_bc_send"));
    await press(ADMIN, "admin_cancel");
    assert.ok(!last(await press(ADMIN, "admin_bc_send")).text.includes("Sending to"), "A cancelled message is not sent");
  });

  await test("Staff reply to customers and change the status", async () => {
    const inquiry = getAllInquiries().find((i) => i.telegramId === 101 && i.type === "question");
    await press(SUPPORT, `admin_inq_reply_${inquiry.id}`);
    const preview = last(await say(SUPPORT, "Yes, we can & will <help>."));
    assert.ok(preview.text.includes("&lt;help&gt;") && actionsOf(preview).includes("admin_reply_send"));
    await press(SUPPORT, "admin_reply_send");
    assert.ok(bot.sent.some((m) => m.chatId === 101 && m.text.includes("Reply from Ariiti Tech") && m.text.includes(inquiry.id)));
    assert.strictEqual(getAllInquiries().find((i) => i.id === inquiry.id).status, "answered");
    await press(SUPPORT, `admin_inq_status_closed_${inquiry.id}`);
    assert.strictEqual(getAllInquiries().find((i) => i.id === inquiry.id).status, "closed");

    const [lead] = getAllLeads();
    bot.failFor.add(101);
    await press(SUPPORT, `admin_lead_reply_${lead.leadId}`);
    await say(SUPPORT, "Hello");
    assert.ok(last(await press(SUPPORT, "admin_reply_send")).text.includes("not delivered"));
    assert.strictEqual(lead.replies.length, 0, "A failed reply is not recorded");
    bot.failFor.clear();
    await press(SUPPORT, `admin_lead_status_won_${lead.leadId}`);
    assert.strictEqual(lead.status, "won");
  });

  await test("My Requests: customers follow only their own requests and can write again", async () => {
    const lead = getAllLeads().find((l) => l.telegramId === 101);
    const open = `req_view_lead_${lead.leadId}`;
    assert.ok(actionsOf(last(await say(101, "/requests"))).includes(open));
    assert.ok(last(await say(101, "status of my request")).text.includes("My Requests"));
    assert.ok(last(await press(101, open)).text.includes("Confirmed"));

    for (const action of [open, `req_write_lead_${lead.leadId}`]) {
      assert.ok(last(await press(105, action)).text.includes("could not be found"), "Another customer's request stays private");
    }
    assert.ok(last(await press(105, "view_requests")).text.includes("not sent any requests"));
    assert.ok(last(await say(101, "/requests", { chat: { id: -900, type: "group" } })).text.includes("private chat"));

    await press(101, `req_write_lead_${lead.leadId}`);
    await say(101, "Please add <barcode> & stock");
    assert.ok(bot.sent.some((m) => m.chatId === SUPPORT && m.text.includes("&lt;barcode&gt;") && m.text.includes(lead.leadId)));
    assert.strictEqual(bot.sent.filter((m) => m.chatId === ADMIN && m.text.includes("&lt;barcode&gt;")).length, 1, "One alert, not two");
    assert.ok(last(await press(101, open)).text.includes("&lt;barcode&gt;"));
    const inbox = last(await press(SUPPORT, "admin_nav_leads"));
    assert.ok(buttonsOf(inbox).some((b) => b.text.startsWith("New message")));

    await press(SUPPORT, `admin_lead_reply_${lead.leadId}`);
    await say(SUPPORT, "It is included.");
    await press(SUPPORT, "admin_reply_send");
    const reply = bot.sent.find((m) => m.chatId === 101);
    assert.ok(actionsOf(reply).includes(`req_write_lead_${lead.leadId}`));
    assert.ok(last(await press(101, open)).text.includes("It is included."));
    assert.ok(!buttonsOf(last(await press(SUPPORT, "admin_nav_leads"))).some((b) => b.text.startsWith("New message")));

    for (let i = 0; i < 14; i++) {
      await press(101, `req_write_lead_${lead.leadId}`);
      await say(101, "OK");
    }
    assert.ok(last(await press(101, `req_write_lead_${lead.leadId}`)).text.includes("in an hour"));
  });

  await test("Staff send a status to the customer, and see and download the figures", async () => {
    const lead = getAllLeads().find((l) => l.telegramId === 101);
    await press(SUPPORT, `admin_lead_status_proposal_${lead.leadId}`);
    assert.ok(!bot.sent.some((m) => m.chatId === 101), "Changing the status alone informs nobody");
    await press(SUPPORT, `admin_lead_tell_${lead.leadId}`);
    assert.ok(bot.sent.some((m) => m.chatId === 101 && m.text.includes("Proposal prepared") && m.text.includes(lead.leadId)));
    bot.failFor.add(101);
    assert.ok(last(await press(SUPPORT, `admin_lead_tell_${lead.leadId}`)).text.includes("not delivered"));
    bot.failFor.clear();

    assert.ok(last(await press(SUPPORT, "admin_nav_overview")).text.includes("All time: 1"));
    lead.projectDescription = "=HYPERLINK(\"x\")";
    bot.documents.length = 0;
    await press(SUPPORT, "admin_export_leads");
    const csv = bot.documents[0].content.toString("utf8");
    assert.strictEqual(bot.documents[0].chatId, SUPPORT);
    assert.ok(csv.includes(lead.leadId) && csv.includes("\"'=HYPERLINK(\"\"x\"\")\""), "Customer text must not run as a formula");
    await press(EDITOR, "admin_export_leads");
    assert.ok(bot.answers[0].text.includes("Access Denied") && bot.documents.length === 1);
  });

  await test("Banners: shown above the main screens in the customer's language, off without a public address", async () => {
    const preview = (message) => message.options.link_preview_options && JSON.parse(message.options.link_preview_options);
    assert.strictEqual(preview(last(await press(101, "main_menu"))), undefined);
    enableBanners("https://bot.example.com");
    assert.ok(preview(last(await press(101, "main_menu"))).url.startsWith("https://bot.example.com/banners/home-en.jpg?v="));
    await press(203, "lang_switch_amharic");
    for (const [action, name] of Object.entries({ view_services: "services", view_requests: "requests", view_solutions: "solutions", start_quote: "quote" })) {
      const shown = preview(last(await press(203, action)));
      assert.ok(shown.url.includes(`/banners/${name}-am.jpg`) && shown.show_above_text, action);
    }
    enableBanners("");
  });

  await test("Admin access: add by username, change the role, remove, protect the primary account", async () => {
    await press(ADMIN, "admin_staff_add");
    const member = last(await say(ADMIN, "@user_103"));
    assert.ok(actionsOf(member).includes("admin_staff_role_editor_103"));
    await press(ADMIN, "admin_staff_role_editor_103");
    assert.strictEqual(getUserRole(103), "editor");

    await press(103, "admin_srv_add_prompt");
    await press(ADMIN, "admin_staff_delok_103");
    assert.strictEqual(getUserRole(103), "customer");
    const servicesBefore = getAllServices().length;
    await say(103, "Late entry");
    assert.strictEqual(getAllServices().length, servicesBefore, "Removed staff cannot finish a form");

    await press(ADMIN, `admin_staff_delok_${ADMIN}`);
    assert.strictEqual(getUserRole(ADMIN), "admin");
    assert.throws(() => removeStaff(ADMIN, ADMIN));
    assert.ok(last(await say(ADMIN, `/block ${EDITOR} test`)).text.includes("cannot be blocked"));
    await say(ADMIN, "/unblock 102");
    assert.ok(!isBlocked(102));
  });

  await test("Clearing the log and restarting need a confirmation", async () => {
    assert.ok(actionsOf(last(await say(ADMIN, "/clearlogs"))).includes("admin_clear_logs_execute"));
    await press(ADMIN, "admin_clear_logs_execute");
    assert.ok(last(await press(ADMIN, "admin_nav_logs")).text.includes("Cleared the activity log"));
    assert.ok(actionsOf(last(await say(ADMIN, "/bot_restart"))).includes("admin_restart_ok"));
  });

  await test("Settings saved by the previous version are upgraded without losing edits", async () => {
    const upgraded = normalizeConfig({
      company: { name: "Ariiti Tech", email: "contact@ariititech.com", website: "https://ariiti.com", phone: "+251900000000" },
      socialLinks: [{ name: "X", url: "https://twitter.com/AriitiTech" }, { name: "Mine", url: "https://example.com" }],
      menuVisibility: { products: false },
    });
    assert.deepStrictEqual([upgraded.company.email, upgraded.company.website, upgraded.company.phone], ["", "", "+251900000000"]);
    assert.ok(upgraded.socialLinks.some((l) => l.name === "Mine") && !upgraded.socialLinks.some((l) => l.name === "X"));
    assert.strictEqual(upgraded.menuVisibility.products, false);
    assert.strictEqual(upgraded.menuVisibility.support, true);
  });

  await test("Channels intent, reminder timer stop, and user lookup", async () => {
    const channelsScreen = last(await say(101, "official channels"));
    assert.ok(channelsScreen.text.includes("Official Channels"), "Channels intent opens Official Channels screen");

    const { setReminder, stopReminderTimers, clearAllReminders } = require("./src/services/reminderService");
    setReminder(101, 101, 60000, "Follow up", bot, "english");
    stopReminderTimers();
    const persisted = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "reminders.json"), "utf8"));
    assert.strictEqual(Object.keys(persisted).length, 1, "stopReminderTimers preserves persisted reminders");
    clearAllReminders();

    const { findUser } = require("./src/services/userService");
    assert.strictEqual(findUser("101abc"), null, "findUser must not match numeric prefix to user ID 101");
    assert.strictEqual(findUser("101")?.id, 101);
  });

  await test("Data is written to the test folder only, as valid JSON", async () => {
    const files = fs.readdirSync(DATA_DIR);
    assert.ok(files.includes("leads.json") && files.includes("announcements.json"));
    for (const file of files) JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), "utf8"));
    assert.ok(getActiveServices().length > 0);
  });

  Date.now = realNow;
  console.log(`\nAll ${results.length} flow tests passed.`);
  process.exit(0);
})().catch((err) => {
  console.error("\nTEST FAILED:", err);
  process.exit(1);
});
