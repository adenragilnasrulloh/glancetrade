# GlanceTrade — crypto glance for Even G2

Live BTC / ETH / SOL prices, 1-tap price alerts, and paper-position PnL on Even Realities G2 smart glasses. Built for the **Heads Up: Even Realities Hackathon** (Even Realities × TVM Ventures × Daos Hub).

**Track:** Exchanges & Stocks (OKX public market data). Read-only — no trading, no custody, no funds, no financial advice.

## What it does (read and write, in seconds)

- **Glance:** one asset per screen — price, 24h change, high/low. Scroll to switch BTC/ETH/SOL.
- **Write:** tap to open the alert page, scroll to pick +1%/+2%/+5% (or negative), tap to **confirm** the alert. When the price crosses, the glance screen shows `★ ALERT HIT ★` while the app is open.
- **Position:** paper PnL for preset positions (entry × qty × side), updated live. Scroll to switch presets.
- **Exit:** double-tap shows the system exit dialog (required on the root page).

Designed for the 576×288 monochrome display: one thing on screen, a few words, no dashboards.

## Architecture

```
G2 glasses ──Bluetooth── Even App (WebView, this app)
                              │ fetch /api/tickers
                              ▼
                     server.mjs (backend proxy)
                              │ OKX public API (no key)
                              ▼
                     https://www.okx.com/api/v5/market/ticker
```

- The glasses app never holds API keys. Market data uses the OKX **public** ticker API (no key). The backend caches for 10s and normalizes to `{symbol, last, open24h, high24h, low24h, changePct24h}`.
- Optional AI digest (`POST /api/digest`) reads `OPENROUTER_API_KEY` from the backend environment only; without it, an extractive fallback keeps the demo working. Never commit a key.
- `app.json` whitelists `https://www.okx.com` and `https://api.coingecko.com` under the `network` permission.

## Setup

Prerequisites: Node.js 18+ and npm. Install the Even Hub tooling once:

```bash
npm install -g @evenrealities/evenhub-cli @evenrealities/evenhub-simulator
```

Run locally (two terminals):

```bash
npm install
npm run backend        # terminal 1 — http://localhost:8787
npm run dev            # terminal 2 — http://localhost:5173 (proxies /api → :8787)
```

Preview on the glasses display:

```bash
evenhub-simulator http://localhost:5173
```

Verify the backend with real data:

```bash
curl http://localhost:8787/api/health
curl http://localhost:8787/api/tickers
```

Build and package:

```bash
npm run build          # tsc + vite → dist/
npm run pack           # build + evenhub pack → .ehpk (optional for submission)
```

## What existed before Nov 23, 2026

- Even Hub `minimal` starter template (Vite + TypeScript + SDK wiring, tap/double-tap handler pattern) from `even-realities/evenhub-templates`.
- Everything else — GlanceTrade UI pages, OKX proxy backend, alert/PnL logic, manifest — was written during the hackathon build week.

## Feature requests for the APIs used

1. OKX public ticker: a lightweight multi-symbol ticker endpoint (one call for N symbols) would cut 3 requests to 1 for glance apps.
2. OKX public API: CORS-friendly responses for browser/WebView clients would remove the need for a proxy for read-only data.
3. Even Hub SDK: a first-party speech-to-text helper (PCM → text) would help every voice app; today each team must bring its own STT backend.
4. Even Hub SDK: background price-watch / wake-on-threshold would let alerts fire while another app is open; today alerts only evaluate while the app is in foreground.
5. Even Hub simulator: a headless screenshot/automation mode for CI and demo recording on machines without a display.

## Safety

- Read-only public market data only. No orders, no transfers, no custody, no personalized financial advice. Position PnL is paper math on presets.
- No secrets in the repo. `.env` is gitignored; the OpenRouter key (optional) lives only in the backend environment.
