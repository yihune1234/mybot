# Ariiti Tech Telegram Bot

Official Telegram bot for Ariiti Tech: company information, services, projects,
announcements, and customer support. Multilingual (English, Afaan Oromoo,
Amharic) with an admin panel, quote/support forms, broadcasts, reminders,
AI-assisted answers, media provenance verification, and weather.

Built with Node.js, `node-telegram-bot-api`, and MongoDB (with local-JSON
fallback).

## Prerequisites

- Node.js ≥22 (<25)
- A Telegram bot token from [@BotFather](https://t.me/botfather)
- Optional but recommended: MongoDB (Atlas or self-hosted)

## Local development

```bash
# Install dependencies
npm install

# Copy the example environment file and fill in the values
cp .env.example .env
# Edit .env, at minimum set TELEGRAM_BOT_TOKEN

# Run in development (auto-restarts on file changes)
npm run dev

# Run in production mode
npm start
```

The bot starts in **polling** mode unless `PUBLIC_URL` (or Render's
`RENDER_EXTERNAL_URL`) is set, in which case it uses a webhook.

## Environment variables

| Variable | Required | Default | Description |
|---|---|---|---|
| `TELEGRAM_BOT_TOKEN` | Yes | — | Bot token from @BotFather |
| `MONGO_URI` | No | — | MongoDB connection string; local files only when omitted |
| `ADMIN_CHAT_ID` | No | — | Comma-separated admin Telegram user IDs (first is primary admin) |
| `GEMINI_API_KEY` / `GOOGLE_API_KEY` | No | — | Enables AI answers |
| `WEATHER_API_KEY` | No | — | OpenWeatherMap key; unauthenticated fallback when omitted |
| `GEMINI_MODEL` | No | `gemini-2.0-flash` | Gemini model for AI answers |
| `AI_ENABLED` | No | `true` | Set `false` to disable AI answers |
| `PUBLIC_URL` | No | — | Public URL for webhooks/banners (Render sets `RENDER_EXTERNAL_URL`) |
| `PORT` | No | `3000` | Health check / webhook server port |
| `DATA_DIR` | No | `./data` | Folder for local JSON data |
| `WEBHOOK_SECRET` | No | derived from token | Webhook secret token |

See `.env.example` for a copy-and-paste template.

## Deployment (Render)

1. Create a new **Web Service** on Render and connect this repository.
2. Render reads `render.yaml` (blueprint) or you can set the env vars above in
   the dashboard. `TELEGRAM_BOT_TOKEN`, `MONGO_URI`, and `ADMIN_CHAT_ID` are
   not stored in the repository.
3. Build command: `npm ci --omit=dev`
4. Start command: `node bot.js`

Render deletes local files on every deploy, so `MONGO_URI` is strongly
recommended to persist content and user data.

## Admin panel

The first ID in `ADMIN_CHAT_ID` is the primary administrator. Admins open the
panel with `/admin` and can manage content, users, roles, broadcasts, and
settings. Roles:

- **Administrator** — full access
- **Content editor** — company info, services, products, projects, team, announcements
- **Support agent** — service requests, questions, feedback

## Testing

```bash
# Run the full verification suite
npm test
```

Tests use plain Node `assert` plus a shared fake Telegram bot in
`test_support.js`, and run against a temporary data folder — they never touch
live data.

## Project structure

```
bot.js            # Entry point: updates, webhook, health check, start/shutdown
src/handlers/     # Message, callback, command, admin, forms, media, screens
src/services/     # AI, i18n, users, leads, RBAC, broadcast, notifications, ...
src/models/       # Mongoose schemas
src/i18n/         # Translation files (en, om, am)
src/config/       # Default company content
src/utils/        # Data store, DB, constants, helpers, logger, UI components
replies.json      # Prepared trigger replies
render.yaml       # Render blueprint
```

## Security notes

- Never commit `.env` or the bot token.
- Webhook requests are validated with a constant-time comparison of the
  `X-Telegram-Bot-Api-Secret-Token` header.
- Admin actions check role-based permissions on every request.
- Customer-submitted HTML is escaped before being sent to Telegram.
