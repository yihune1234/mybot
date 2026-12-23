/**
 * Starts the real bot.js against a local server that stands in for Telegram.
 * It covers startup, the webhook, polling, shutdown and restart.
 */
const { DATA_DIR } = require("./test_support");
const assert = require("assert");
const fs = require("fs");
const http = require("http");
const path = require("path");
const { spawn } = require("child_process");

const ADMIN = 7458921957;
const PORT = 38217;
const calls = [];
let pendingUpdates = [];
let updateId = 1;
let refuse = null; // Lets a test answer a Telegram method with an error.
let getMeDelay = 0;

const telegram = http.createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  const method = path.basename(url.pathname);
  let body = "";
  req.on("data", (chunk) => { body += chunk; });
  req.on("end", () => {
    const params = { ...Object.fromEntries(url.searchParams), ...Object.fromEntries(new URLSearchParams(body)) };
    calls.push({ method, params });
    const send = (result) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, result }));
    };
    const refusal = refuse && refuse(method);
    if (refusal) {
      res.writeHead(refusal, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ ok: false, error_code: refusal, description: "refused by the test" }));
    }
    if (method === "getMe") return setTimeout(send, getMeDelay, { id: 1, is_bot: true, username: "AriitiTechBot" });
    if (method === "getUpdates") {
      const updates = pendingUpdates.filter((u) => u.update_id >= Number(params.offset || 0));
      pendingUpdates = [];
      return setTimeout(() => send(updates), 100);
    }
    return send(method.startsWith("send") ? { message_id: 9, chat: { id: 1 } } : true);
  });
});

const message = (userId, text) => ({
  update_id: updateId++,
  message: { message_id: 1, date: 0, text, from: { id: userId, first_name: "Test", language_code: "en" }, chat: { id: userId, type: "private" } },
});
const press = (userId, data) => ({
  update_id: updateId++,
  callback_query: { id: "1", data, from: { id: userId, first_name: "Test" }, message: { message_id: 1, chat: { id: userId, type: "private" } } },
});

async function until(check, what) {
  const end = Date.now() + 15000;
  while (Date.now() < end) {
    const value = check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Timed out: ${what}`);
}

const children = new Set();

function startBot(env) {
  const preload = path.join(DATA_DIR, "redirect.js");
  const library = JSON.stringify(require.resolve("node-telegram-bot-api"));
  fs.writeFileSync(preload, `require(${library}).prototype._buildURL = (method) => "http://127.0.0.1:${telegram.address().port}/" + method;`);
  calls.length = 0;
  const child = spawn(process.execPath, ["-r", preload, "bot.js"], {
    cwd: __dirname,
    // Empty values stop a local .env file from adding live settings.
    env: { ...process.env, TELEGRAM_BOT_TOKEN: "1:TEST", PORT, MONGO_URI: "", ADMIN_CHAT_ID: String(ADMIN), GEMINI_API_KEY: "", GOOGLE_API_KEY: "", PUBLIC_URL: "", RENDER_EXTERNAL_URL: "", WEBHOOK_SECRET: "", ...env },
  });
  child.output = "";
  child.stdout.on("data", (d) => { child.output += d; });
  child.stderr.on("data", (d) => { child.output += d; });
  child.exited = new Promise((resolve) => child.on("exit", (code) => { children.delete(child); resolve(code); }));
  children.add(child);
  return child;
}

function post(body, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ port: PORT, path: "/webhook", method: "POST", headers }, (res) => { res.resume(); resolve(res.statusCode); });
    req.on("error", reject);
    req.end(typeof body === "string" ? body : JSON.stringify(body));
  });
}

const sentTo = (userId, part) => calls.find((c) => ["sendMessage", "editMessageText"].includes(c.method) && Number(c.params.chat_id) === userId && c.params.text.includes(part));
const pass = (text) => console.log(`PASS  ${text}`);

(async () => {
  await new Promise((resolve) => telegram.listen(0, "127.0.0.1", resolve));

  // Webhook
  let bot = startBot({ PUBLIC_URL: "https://bot.example.com/" });
  await until(() => calls.some((c) => c.method === "setMyShortDescription"), "webhook startup");
  const hook = calls.find((c) => c.method === "setWebHook").params;
  assert.strictEqual(hook.url, "https://bot.example.com/webhook");
  assert.ok(/^[a-f0-9]{64}$/.test(hook.secret_token));
  assert.ok(calls.some((c) => c.method === "setMyCommands" && c.params.language_code === "om"));
  const publicCommands = calls.find((c) => c.method === "setMyCommands" && !c.params.scope).params.commands;
  assert.ok(!publicCommands.includes("admin"), "Staff commands are not in the public menu");
  pass("Webhook start: secret set, command menus and profile text updated");

  const secret = { "X-Telegram-Bot-Api-Secret-Token": hook.secret_token };
  assert.strictEqual(await post(message(ADMIN, "/admin")), 401);
  assert.strictEqual(await post(message(ADMIN, "/admin"), { "X-Telegram-Bot-Api-Secret-Token": "wrong" }), 401);
  assert.strictEqual(await post("not json", secret), 400);
  assert.strictEqual(await post("x".repeat(1024 * 1024 + 10), secret), 413);
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.ok(!sentTo(ADMIN, "Admin Panel"), "A forged update must do nothing");
  assert.strictEqual(await post(message(ADMIN, "/admin"), secret), 200);
  await until(() => sentTo(ADMIN, "Admin Panel"), "a real update");
  pass("Webhook updates without the secret are rejected; real updates are answered");

  const health = await fetch(`http://127.0.0.1:${PORT}/`).then((r) => r.json());
  assert.strictEqual(health.status, "ok");

  await post(press(ADMIN, "main_menu"), secret);
  const home = await until(() => calls.find((c) => c.params.link_preview_options), "a screen with a banner");
  const banner = new URL(JSON.parse(home.params.link_preview_options).url);
  assert.strictEqual(banner.origin, "https://bot.example.com");
  const image = await fetch(`http://127.0.0.1:${PORT}${banner.pathname}${banner.search}`);
  assert.deepStrictEqual([image.status, image.headers.get("content-type")], [200, "image/jpeg"]);
  assert.ok((await image.arrayBuffer()).byteLength > 5000);
  for (const name of ["none-en.jpg", "../../package.json", "%2e%2e/%2e%2e/package.json"]) {
    assert.notStrictEqual((await fetch(`http://127.0.0.1:${PORT}/banners/${name}`)).headers.get("content-type"), "image/jpeg");
  }
  assert.strictEqual((await fetch(`http://127.0.0.1:${PORT}/banners/%2e%2e%2f%2e%2e%2fpackage.json`)).status, 404);
  pass("Banners are served from the bot's own address, and no other files are");
  bot.kill("SIGTERM");
  assert.strictEqual(await bot.exited, 0);
  assert.ok(JSON.parse(fs.readFileSync(path.join(DATA_DIR, "users.json"))).some((u) => u.id === ADMIN));
  pass("Health check responds, and a stop signal saves the data and ends normally");

  // Render: the address comes from RENDER_EXTERNAL_URL, and a message may be what wakes the bot.
  let refusals = 1;
  refuse = (method) => (method === "setWebHook" && refusals-- > 0 ? 400 : null);
  getMeDelay = 1500;
  bot = startBot({ RENDER: "true", RENDER_EXTERNAL_URL: "https://mybot.onrender.com" });
  await until(() => calls.some((c) => c.method === "getMe"), "Render startup");
  assert.strictEqual((await fetch(`http://127.0.0.1:${PORT}/`)).status, 503, "Not ready while loading");
  const early = post(message(ADMIN, "/admin"), secret);
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.ok(!sentTo(ADMIN, "Admin Panel"), "An early update waits until the content is loaded");
  assert.strictEqual(await early, 200);
  await until(() => sentTo(ADMIN, "Admin Panel"), "the update that woke the bot");
  assert.strictEqual((await fetch(`http://127.0.0.1:${PORT}/`)).status, 200);
  await until(() => calls.some((c) => c.method === "setMyShortDescription"), "webhook retry");
  assert.deepStrictEqual(calls.filter((c) => c.method === "setWebHook").map((c) => c.params.url), Array(2).fill("https://mybot.onrender.com/webhook"));
  assert.ok(!calls.some((c) => c.method === "getUpdates"), "The bot must not poll on Render");
  bot.kill("SIGTERM");
  assert.strictEqual(await bot.exited, 0);
  getMeDelay = 0;
  pass("Render: uses the webhook without PUBLIC_URL, keeps early updates, and retries the webhook");

  refuse = () => 401;
  bot = startBot({ RENDER_EXTERNAL_URL: "https://mybot.onrender.com" });
  assert.strictEqual(await bot.exited, 1);
  assert.ok(bot.output.includes("does not accept TELEGRAM_BOT_TOKEN"), bot.output);
  refuse = null;
  pass("A wrong token stops the start with a clear message");

  // Polling
  bot = startBot({});
  await until(() => calls.some((c) => c.method === "getUpdates"), "polling startup");
  pendingUpdates.push(message(42, "/start"));
  await until(() => sentTo(42, "Please select your preferred language"), "a polled message");
  pendingUpdates.push(press(42, "lang_switch_english"));
  await until(() => sentTo(42, "Welcome to Ariiti Tech"), "a polled button");
  pass("Polling: messages and buttons are answered");

  pendingUpdates.push(press(ADMIN, "admin_restart_ok"));
  assert.strictEqual(await bot.exited, 1);
  assert.ok(!/unhandled/i.test(bot.output), bot.output);
  pass("Restart ends the process with code 1, so a process manager starts it again");

  bot = startBot({ TELEGRAM_BOT_TOKEN: "" });
  assert.strictEqual(await bot.exited, 1);
  assert.ok(bot.output.includes("TELEGRAM_BOT_TOKEN is not set"));
  pass("A missing token stops the start with a clear message");

  console.log("\nAll startup tests passed.");
  process.exit(0);
})().catch((err) => {
  console.error("\nTEST FAILED:", err);
  for (const child of children) {
    console.error(child.output);
    child.kill("SIGKILL");
  }
  process.exit(1);
});
