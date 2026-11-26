import {
  waitForEvenAppBridge,
  TextContainerProperty,
  CreateStartUpPageContainer,
  TextContainerUpgrade,
  OsEventTypeList,
} from '@evenrealities/even_hub_sdk'

// GlanceTrade — live crypto glance + 1-tap alert + position PnL for Even G2.
// Track: Exchanges & Stocks (OKX public market data, read-only).
// Read-and-write: scroll picks asset/page, tap confirms alert or position preset.
// Double-tap exits (system dialog, required on root page).

type Ticker = {
  symbol: string
  last: number
  open24h: number
  high24h: number
  low24h: number
  changePct24h: number
  ts: number
  closes16h?: number[]
}

function sparkline(closes?: number[]): string {
  if (!closes || closes.length < 2) return ''
  const blocks = '▁▂▃▄▅▆▇█'
  const min = Math.min(...closes)
  const max = Math.max(...closes)
  const span = max - min || 1
  return closes.map((c) => blocks[Math.min(7, Math.floor(((c - min) / span) * 8))]).join('')
}

const BACKEND = '/api/tickers'
const REFRESH_MS = 15_000

// Demo position presets (read-only PnL math, no trading, no funds).
// First preset mirrors a real paper-voucher position shape for the demo.
const PRESETS = [
  { label: 'SOL long 0.73 @ 67.647', symbol: 'SOL', entry: 67.647, qty: 0.73, side: 1 },
  { label: 'BTC long 0.01 @ 60000', symbol: 'BTC', entry: 60000, qty: 0.01, side: 1 },
  { label: 'ETH short 0.5 @ 3200', symbol: 'ETH', entry: 3200, qty: 0.5, side: -1 },
] as const

let tickers: Ticker[] = []
let assetIdx = 2 // start on SOL
let page = 0 // 0 price, 1 alert, 2 position
let alertPct = 2 // +2% / -2% cycle
let alertPrice: number | null = null
let alertSymbol = ''
let presetIdx = 0
let lastError = ''
let updatedAt = ''

const bridge = await waitForEvenAppBridge()

function fmtPrice(n: number): string {
  if (n >= 1000) return n.toLocaleString('en-US', { maximumFractionDigits: 0 })
  if (n >= 10) return n.toFixed(2)
  return n.toFixed(4)
}

function fmtPct(n: number): string {
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`
}

function arrow(n: number): string {
  return n >= 0 ? '▲' : '▼'
}

function current(): Ticker | undefined {
  return tickers[assetIdx]
}

function render(): string {
  const t = current()
  const head = 'GlanceTrade · OKX live'
  if (!t) {
    return `${head}\n\n${lastError ? `Offline: ${lastError}` : 'Loading prices…'}\n\nScroll: page · Tap: confirm\nDouble-tap: exit`
  }
  const alertHit =
    alertPrice !== null && alertSymbol === t.symbol &&
    ((alertPct > 0 && t.last >= alertPrice) || (alertPct < 0 && t.last <= alertPrice))

  if (page === 0) {
    return [
      head,
      '',
      `${t.symbol}/USDT  $${fmtPrice(t.last)}`,
      `${arrow(t.changePct24h)} ${fmtPct(t.changePct24h)} 24h`,
      sparkline(t.closes16h) ? `16h ${sparkline(t.closes16h)}` : '',
      `H $${fmtPrice(t.high24h)}  L $${fmtPrice(t.low24h)}`,
      alertHit ? '★ ALERT HIT ★' : alertPrice !== null && alertSymbol === t.symbol ? `Alert: $${fmtPrice(alertPrice)}` : '',
      '',
      'Scroll: asset · Tap: alert page',
      updatedAt ? `Updated ${updatedAt}` : '',
    ].filter(Boolean).join('\n')
  }
  if (page === 1) {
    const target = t.last * (1 + alertPct / 100)
    return [
      'Set price alert',
      '',
      `${t.symbol} now $${fmtPrice(t.last)}`,
      `Alert at ${fmtPct(alertPct)} → $${fmtPrice(target)}`,
      alertHit ? '★ ALERT HIT ★' : '',
      '',
      'Scroll: change % · Tap: CONFIRM',
      'Tap again on price page to clear',
    ].filter(Boolean).join('\n')
  }
  const p = PRESETS[presetIdx]
  const pt = tickers.find((x) => x.symbol === p.symbol)
  const pnl = pt ? (pt.last - p.entry) * p.qty * p.side : 0
  const pnlPct = pt && p.entry > 0 ? ((pt.last - p.entry) / p.entry) * 100 * p.side : 0
  return [
    'Position PnL (paper)',
    '',
    p.label,
    pt ? `Now $${fmtPrice(pt.last)}` : 'Now —',
    `PnL ${pnl >= 0 ? '+' : ''}$${pnl.toFixed(2)} (${fmtPct(pnlPct)})`,
    '',
    'Scroll: preset · Tap: price page',
    'Read-only. No trading.',
  ].join('\n')
}

async function paint() {
  await bridge.textContainerUpgrade(
    new TextContainerUpgrade({ containerID: 1, containerName: 'main', content: render() }),
  )
}

async function refresh() {
  try {
    const res = await fetch(BACKEND)
    if (!res.ok) throw new Error(`backend ${res.status}`)
    const json = await res.json()
    tickers = json.tickers || []
    lastError = ''
    updatedAt = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  } catch (e) {
    lastError = String((e as Error)?.message || e).slice(0, 60)
  }
  await paint()
}

const mainText = new TextContainerProperty({
  xPosition: 0,
  yPosition: 0,
  width: 576,
  height: 288,
  borderWidth: 0,
  borderColor: 5,
  paddingLength: 4,
  containerID: 1,
  containerName: 'main',
  content: 'GlanceTrade\n\nLoading prices…',
  isEventCapture: 1,
})

const result = await bridge.createStartUpPageContainer(
  new CreateStartUpPageContainer({ containerTotalNum: 1, textObject: [mainText] }),
)
console.log('Page created:', result === 0 ? 'success' : `failed (${result})`)

function eventTypeOf(envelope?: { eventType?: OsEventTypeList }): OsEventTypeList | null {
  if (!envelope) return null
  return envelope.eventType ?? OsEventTypeList.CLICK_EVENT
}

const unsubscribe = bridge.onEvenHubEvent(async (event) => {
  const sysType = eventTypeOf(event.sysEvent)
  const textType = eventTypeOf(event.textEvent)

  if (sysType === OsEventTypeList.DOUBLE_CLICK_EVENT || textType === OsEventTypeList.DOUBLE_CLICK_EVENT) {
    bridge.shutDownPageContainer(1)
    return
  }
  if (sysType === OsEventTypeList.SYSTEM_EXIT_EVENT || sysType === OsEventTypeList.ABNORMAL_EXIT_EVENT) {
    unsubscribe()
    return
  }

  const scrollDown = sysType === OsEventTypeList.SCROLL_BOTTOM_EVENT || textType === OsEventTypeList.SCROLL_BOTTOM_EVENT
  const scrollUp = sysType === OsEventTypeList.SCROLL_TOP_EVENT || textType === OsEventTypeList.SCROLL_TOP_EVENT
  const tap = sysType === OsEventTypeList.CLICK_EVENT || textType === OsEventTypeList.CLICK_EVENT

  if (scrollDown || scrollUp) {
    const dir = scrollDown ? 1 : -1
    if (page === 0 && tickers.length > 0) assetIdx = (assetIdx + dir + tickers.length) % tickers.length
    else if (page === 1) {
      const steps = [1, 2, 5, -1, -2, -5]
      const i = steps.indexOf(alertPct)
      alertPct = steps[(i + dir + steps.length) % steps.length]
    } else if (page === 2) presetIdx = (presetIdx + dir + PRESETS.length) % PRESETS.length
    await paint()
    return
  }

  if (tap) {
    const t = current()
    if (page === 0) {
      // Tap on price page: go to alert page (or clear alert if already hit)
      if (t && alertPrice !== null && alertSymbol === t.symbol) {
        alertPrice = null
        await paint()
        return
      }
      page = 1
    } else if (page === 1) {
      // Tap confirms the alert — the write action. Then show paper PnL page.
      if (t) {
        alertPrice = t.last * (1 + alertPct / 100)
        alertSymbol = t.symbol
      }
      page = 2
    } else {
      page = 0
    }
    await paint()
  }
})

await refresh()
setInterval(refresh, REFRESH_MS)
