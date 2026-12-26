# TrackFlow

An AI-powered, offline-capable PWA Expense Tracker. Built with Next.js 15 (App Router), TypeScript, Tailwind CSS, MongoDB Atlas, Upstash Redis, NextAuth v5 (Auth.js), and the Vercel AI SDK with Google Gemini 2.0 Flash.

## Feature Overview

| Module | Status | Description |
| --- | --- | --- |
| Gmail auto-import | ✅ | Connect Gmail (read-only). Card / UPI / bank alerts, receipts and subscription renewals become transactions automatically; uncertain ones wait in a review inbox. Duplicate detection, sender ignore list, adjustable strictness. The first import starts at the beginning of the current month (or 7-180 days back); after that, only new mail is read. |
| Free AI with fallback | ✅ | Every AI call goes through a chain of free models (several Gemini models → OpenRouter `:free` models → `openrouter/free`). If one is rate-limited or out of quota, the next takes over. |
| AI Engine (NLP) | ✅ | Free-text like *"Spent 500 on dinner"* becomes a structured transaction. |
| AI Engine (Vision) | ✅ | Receipt photo / PDF → OCR + field extraction. |
| Smart Subscriptions | ✅ | Deterministic recurring-charge detection plus renewal emails. Monthly / yearly cost, a **Manage / cancel** link for each subscription (official pages for well-known services, or your own link), cancel / pause / ignore. |
| Bill reminders | ✅ | "Upcoming bills" on the dashboard, plus a push reminder 3 days before a renewal. |
| Push notifications | ✅ | Web Push for budget thresholds, new subscriptions, upcoming bills and Gmail imports. Works on Android and desktop, and on iOS 16.4+ once the app is added to the Home Screen. |
| Only real money counts | ✅ | Self transfers and store-wallet money (e.g. gift card or Google Play balance) stay in the history but out of every total. New sources are asked about once and remembered, or excluded with one click. |
| Split expenses | ✅ | Split anything you paid with friends, see who owes you what, settle up per expense or per person, and send a ready-made WhatsApp reminder with your UPI ID. |
| Chat with your Data | ✅ | Tool-calling chat over transactions, budgets, subscriptions and split balances. |
| Budget Envelopes | ✅ | Category limits with progress tracking and push alerts. |
| Multi-Currency | ✅ (INR, USD, EUR) | Stores local + base currency with captured FX rate. |
| Data Portability | ✅ | `/api/export?format=csv\|json` (also in Settings). |
| PWA | ✅ | Installable, offline fallback page, service worker with push. |

Everything runs on free tiers: MongoDB Atlas M0, Vercel Hobby, Google AI Studio (Gemini), Gmail API, optional Upstash Redis.

See [ROADMAP.md](ROADMAP.md) for planned features.

## Tech Stack

- **Framework:** Next.js 15+ (App Router) + React 19
- **Language:** TypeScript (strict)
- **Styling:** Tailwind CSS (mobile-first, dark mode via `class`, defaults to dark)
- **Database:** MongoDB Atlas via Mongoose
- **Cache:** Upstash Redis (serverless)
- **Auth:** NextAuth v5 (Auth.js): Google, Facebook
- **AI:** Vercel AI SDK: fallback chain of free models (Google Gemini free tier → OpenRouter `:free` models)
- **Email:** Gmail REST API (read-only), plain `fetch`, no extra SDK
- **Icons:** Lucide React

## Quick Start

```bash
npm install
cp .env.example .env.local   # then fill in the values
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

**Free AI with automatic fallback:** set `GOOGLE_GENERATIVE_AI_API_KEY` ([aistudio.google.com/apikey](https://aistudio.google.com/apikey)) and/or `OPENROUTER_API_KEY` ([openrouter.ai/keys](https://openrouter.ai/keys)). Every AI call (chat, receipt scanning, Gmail parsing) goes through a chain of free models: several Gemini models, each with its own free quota, then free OpenRouter models, then `openrouter/free`, which auto-picks any available free model. When a model is rate-limited, out of quota, or can't handle the request (no image or tool support), the next one takes over, and the failed model is skipped for a cool-down period. You can set your own order with `AI_MODELS` (see `.env.example`). Without any key the app still works, and Gmail import falls back to built-in parsing rules.

## Gmail Setup (one-time, free)

Gmail import reuses your Google sign-in OAuth client.

1. **Enable the API:** [Google Cloud Console](https://console.cloud.google.com/) → *APIs & Services → Library* → enable **Gmail API** for the project that holds your OAuth client.
2. **Add the scope:** *Google Auth Platform → Data Access* → *Add or remove scopes* → add `https://www.googleapis.com/auth/gmail.readonly`.
3. **Add the redirect URI:** *Clients* → your web client → *Authorized redirect URIs* → add
   - `http://localhost:3000/api/integrations/gmail/callback`
   - `https://YOUR-DOMAIN/api/integrations/gmail/callback`
4. **Publish the app:** *Audience* → **Publish app** (status *In production*).
   - ⚠️ Don't skip this. While the app is in *Testing*, Google expires Gmail tokens every **7 days** and you'd have to reconnect weekly.
   - You don't need Google's verification for personal use. Google shows an "app isn't verified" screen (click *Advanced → Go to TrackFlow*), and unverified apps are capped at 100 users.
5. Set `TOKEN_ENCRYPTION_KEY` and `CRON_SECRET` (see `.env.example`), then open **Settings → Gmail auto-import → Connect Gmail**.

## Push Notifications Setup (free)

1. Generate keys once: `npx web-push generate-vapid-keys`
2. Set `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (`mailto:you@…`), then redeploy.
3. On each device, go to **Settings → Notifications → Push notifications on this device → Enable**.
   - **Android / desktop:** works in Chrome, Edge, Firefox and Samsung Internet. On Android, install the app ("Add to Home screen") for the best experience.
   - **iPhone / iPad (iOS 16.4+):** open the site in Safari, tap **Share → Add to Home Screen**, open TrackFlow from the Home Screen, then enable notifications in Settings.

Browsers deliver pushes through their vendor's free push service, so there's no third-party push provider and no cost. Each alert type has its own toggle in Settings.

### How syncing is scheduled

The background job (`/api/cron/sync`) syncs Gmail and also sends bill reminders. Reminders go out only between 08:00 and 22:00 in your time zone.

| Trigger | Frequency | Cost |
| --- | --- | --- |
| Opening the app | Background sync if the last one is > 30 min old | free |
| *Sync now* button | On demand | free |
| Vercel Cron (`vercel.json`) | Daily (Hobby plan limit) | free |
| GitHub Actions (`.github/workflows/background-sync.yml`) | Every 30 min | free; add `APP_URL` + `CRON_SECRET` repo secrets |

Each run reads only messages after the last sync that match a money-related Gmail search. A local filter drops OTPs, promos and mail without an amount. The rest go to the AI in batches of 6 to stay within free-tier limits. If the AI quota runs out, the remaining emails wait for the next run.

## Project Structure

```
src/
├── app/                 # Next.js App Router routes
│   ├── api/auth/[...nextauth]/  # NextAuth route handler
│   ├── dashboard/               # Protected dashboard
│   ├── login/                   # Social sign-in
│   ├── layout.tsx
│   └── page.tsx
├── components/
│   ├── layout/          # Sidebar (desktop) + BottomNav (mobile)
│   └── providers/       # ThemeProvider
├── lib/
│   ├── auth/            # NextAuth v5 configuration (edge-safe + node)
│   ├── cache/           # Upstash Redis client + withCache helper
│   ├── db/              # MongoDB (Mongoose) singleton connection
│   ├── ai/              # Gemini client + prompts
│   └── utils/           # cn(), currency helpers, etc.
├── models/              # Mongoose schemas (User, Transaction, Budget, ...)
├── types/               # Ambient + shared types
└── actions/             # Server Actions (NLP entry, OCR, exports, ...)
```

## Security Notes

All AI and DB interactions flow through **Server Actions** or **protected Route Handlers**. No secrets or direct DB access ever reach the client.

## License

MIT
