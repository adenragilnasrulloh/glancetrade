// GlanceTrade backend — tiny zero-dependency proxy for Even G2 glasses app.
// Why a backend: Even Hub requires external calls to be whitelisted + CORS-safe,
// and API keys must never ship inside the glasses app. This server holds no keys
// for market data (OKX public API) and reads OPENROUTER_API_KEY from env only
// for the optional AI digest. Never commit a real key.
//
// Run: node server.mjs   (port 8787, override with PORT)

import { createServer } from 'node:http'

const PORT = Number(process.env.PORT || 8787)
const PAIRS = [
  { symbol: 'BTC', instId: 'BTC-USDT' },
  { symbol: 'ETH', instId: 'ETH-USDT' },
  { symbol: 'SOL', instId: 'SOL-USDT' },
]

let cache = { at: 0, data: null }
const CACHE_MS = 10_000

async function fetchOkx(instId) {
  const res = await fetch(`https://www.okx.com/api/v5/market/ticker?instId=${instId}`, {
    headers: { 'User-Agent': 'GlanceTrade/0.1' },
  })
  if (!res.ok) throw new Error(`OKX ${instId} HTTP ${res.status}`)
  const json = await res.json()
  const t = json?.data?.[0]
  if (!t) throw new Error(`OKX ${instId} empty`)
  const last = Number(t.last)
  const open = Number(t.open24h)
  return {
    symbol: instId.split('-')[0],
    instId,
    last,
    open24h: open,
    high24h: Number(t.high24h),
    low24h: Number(t.low24h),
    changePct24h: open > 0 ? ((last - open) / open) * 100 : 0,
    ts: Number(t.ts),
    source: 'okx',
  }
}

async function fetchCandles(instId) {
  const res = await fetch(`https://www.okx.com/api/v5/market/candles?instId=${instId}&bar=1H&limit=16`, {
    headers: { 'User-Agent': 'GlanceTrade/0.1' },
  })
  if (!res.ok) throw new Error(`OKX candles ${instId} HTTP ${res.status}`)
  const json = await res.json()
  const rows = Array.isArray(json?.data) ? json.data : []
  // OKX returns newest first; reverse to chronological closes.
  return rows.map((r) => Number(r[4])).reverse()
}

async function fetchTickers() {
  if (cache.data && Date.now() - cache.at < CACHE_MS) return cache.data
  const settled = await Promise.allSettled(PAIRS.map((p) => fetchOkx(p.instId)))
  const tickers = settled.filter((s) => s.status === 'fulfilled').map((s) => s.value)
  if (tickers.length === 0) throw new Error('all upstream fetches failed')
  // Attach 16h close series for the glance sparkline (best-effort).
  await Promise.allSettled(
    tickers.map(async (t) => {
      t.closes16h = await fetchCandles(t.instId)
    }),
  )
  const data = { tickers, fetchedAt: new Date().toISOString(), source: 'okx-public' }
  cache = { at: Date.now(), data }
  return data
}

// Optional AI digest (TeleGlance path). Uses OpenRouter free model when
// OPENROUTER_API_KEY is set in env; otherwise falls back to an extractive
// summary so the demo never hard-fails. Key is read from env, never logged.
async function digest(messages) {
  const text = (Array.isArray(messages) ? messages : []).join('\n').slice(0, 4000)
  if (!text.trim()) return { summary: 'No messages.', source: 'empty' }
  const key = process.env.OPENROUTER_API_KEY
  if (!key) {
    const lines = text.split('\n').filter(Boolean).slice(0, 3)
    return { summary: lines.join(' · ').slice(0, 280), source: 'extractive-fallback' }
  }
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: process.env.OPENROUTER_MODEL || 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
      messages: [
        { role: 'system', content: 'Summarize for smart glasses: max 2 short lines, max 160 chars total. No preamble.' },
        { role: 'user', content: text },
      ],
      max_tokens: 120,
    }),
  })
  if (!res.ok) throw new Error(`OpenRouter HTTP ${res.status}`)
  const json = await res.json()
  return { summary: (json?.choices?.[0]?.message?.content || '').trim().slice(0, 280), source: 'openrouter' }
}

function send(res, code, obj) {
  res.writeHead(code, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  })
  res.end(JSON.stringify(obj))
}

const server = createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204, {})
  const url = new URL(req.url, `http://localhost:${PORT}`)
  try {
    if (url.pathname === '/api/health') return send(res, 200, { ok: true, service: 'glancetrade-backend' })
    if (url.pathname === '/api/tickers') return send(res, 200, await fetchTickers())
    if (url.pathname === '/api/digest' && req.method === 'POST') {
      let body = ''
      req.on('data', (c) => (body += c))
      req.on('end', async () => {
        try {
          const parsed = JSON.parse(body || '{}')
          send(res, 200, await digest(parsed.messages))
        } catch (e) {
          send(res, 500, { error: String(e?.message || e) })
        }
      })
      return
    }
    return send(res, 404, { error: 'not found', routes: ['/api/health', '/api/tickers', 'POST /api/digest'] })
  } catch (e) {
    return send(res, 502, { error: String(e?.message || e) })
  }
})

server.listen(PORT, () => console.log(`GlanceTrade backend on http://localhost:${PORT}`))
