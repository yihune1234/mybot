/** Checks AI answers with a local stand-in for the AI provider. No request leaves this machine. */
const { createFakeBot } = require("./test_support");
const assert = require("assert");

process.env.GEMINI_API_KEY = "test-key";
const requests = [];
let respond;
global.fetch = async (url, options) => {
  requests.push({ url: String(url), body: JSON.parse(options.body) });
  return respond();
};
const answerWith = (text) => () =>
  new Response(JSON.stringify({ candidates: [{ content: { role: "model", parts: [{ text }] } }] }), { headers: { "Content-Type": "application/json" } });
const failWith = (status) => () => new Response(JSON.stringify({ error: { message: "unavailable" } }), { status, headers: { "Content-Type": "application/json" } });

const { buildContents } = require("./src/services/aiService");
const { changeMode } = require("./src/services/aiModeService");
const { setUserLanguage } = require("./src/services/userService");
const { handleMessage } = require("./src/handlers/messageHandler");

const bot = createFakeBot();
const USER = 301;
const say = async (text) => {
  bot.sent.length = 0;
  requests.length = 0;
  await handleMessage({ from: { id: USER, first_name: "Sara", language_code: "en" }, chat: { id: USER, type: "private" }, text }, bot);
  return bot.sent.filter((m) => m.chatId === USER).at(-1);
};
const pass = (text) => console.log(`PASS  ${text}`);

(async () => {
  setUserLanguage(USER, "english");

  respond = answerWith("Yes. **Ariiti Tech** connects <systems> & payments.");
  const reply = await say("does telebirr matter");
  assert.ok(reply.text.includes("<b>Ariiti Tech</b> connects &lt;systems&gt; &amp; payments."), reply.text);
  const { systemInstruction, contents } = requests[0].body;
  const facts = systemInstruction.parts.map((part) => part.text).join("\n");
  assert.ok(facts.includes("Yihune Belay, Co-Founder & Co-Chief Executive Officer (Co-CEO)"));
  assert.ok(facts.includes("Burka Darimo, Co-Founder & Co-Chief Executive Officer (Co-CEO)"));
  assert.ok(facts.includes("Ariiti Market") && !facts.includes("Burka Exam"), "Hidden projects are not given to the AI");
  assert.ok(!/PLC|251911000000|ariti\.com/.test(facts));
  assert.strictEqual(contents.at(-1).parts.at(-1).text, "does telebirr matter");
  pass("AI answers use the current company facts and are formatted safely");

  await say("is telebirr quick");
  const roles = requests[0].body.contents.map((turn) => turn.role);
  assert.deepStrictEqual(roles, ["user", "model", "user"]);
  assert.strictEqual(buildContents([{ role: "bot", text: "a" }, { role: "user", text: "b" }], "c").length, 1);
  pass("Earlier turns are sent in the order the provider expects");

  changeMode("rule_based");
  assert.ok((await say("does telebirr matter")).text.includes("could not match"));
  assert.strictEqual(requests.length, 0, "Rule-based mode must not call the AI");
  changeMode("hybrid");
  pass("Rule-based mode never calls the AI");

  respond = failWith(503);
  assert.ok((await say("does telebirr matter")).text.includes("could not match"));
  assert.ok(requests.length >= 3, "Every configured model is tried");
  pass("When the AI is unavailable, the customer gets the standard menu");

  changeMode("ai_enhanced");
  respond = answerWith("We build custom Telegram bots and web systems.");
  const enhancedReply = await say("tell me about your services and pricing");
  assert.ok(enhancedReply.text.includes("custom Telegram bots"), "AI-enhanced mode answers conversational queries via AI");
  assert.strictEqual(requests[0].body.generationConfig.temperature, 0.3);

  respond = failWith(503);
  const fallbackScreen = await say("show me your services");
  assert.ok(fallbackScreen.text.includes("Services"), "AI-enhanced mode falls back to rule-based screen when AI fails");
  changeMode("hybrid");
  pass("AI-enhanced mode uses AI config and falls back to rule-based on failure");

  console.log("\nAll AI tests passed.");
  process.exit(0);
})().catch((err) => {
  console.error("\nTEST FAILED:", err);
  process.exit(1);
});
