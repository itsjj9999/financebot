// Real market prices, fetched by code so the AI cannot get them wrong.
// They come from CNBC's public price feed: free and without a key, but not an
// official service, so it can stop working. The brief then simply says so.
import './env.js'

// What to show, in this order. "about" explains it in everyday words.
// closeHour: the last trading hour in New York, for when only hourly prices exist.
const MARKETS = [
  { symbol: '.SPX', name: 'S&P 500', about: '500 big US companies' },
  { symbol: '.IXIC', name: 'Nasdaq', about: 'US, mostly technology' },
  { symbol: '.STOXX', name: 'STOXX Europe 600', about: '600 European companies' },
  { symbol: '.N225', name: 'Nikkei 225', about: 'big Japanese companies' },
  { symbol: '@LCO.1', name: 'Brent oil', about: 'one barrel; drives fuel prices', sign: '$', decimals: 2, closeHour: 14 },
  { symbol: '@GC.1', name: 'Gold', about: 'one ounce; where worried money hides', sign: '$' },
  { symbol: 'US10Y', name: 'US 10-year rate', about: 'what the US pays to borrow; pulls loan rates along', rate: true },
  { symbol: 'EUR=', name: 'Euro', about: 'one euro in dollars', sign: '$', decimals: 3 },
  { symbol: 'BTC.CM=', name: 'Bitcoin', about: 'digital money; very jumpy', sign: '$' },
  { symbol: '.VIX', name: 'Fear meter (VIX)', about: 'below 20 is calm, above 30 is fear', decimals: 1, fear: true }
]

const SIGNS = { USD: '$', EUR: '€', GBP: '£' }

async function getJson (url) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(10000) })
      if (!response.ok) throw new Error(`the price feed answered HTTP ${response.status}`)
      return await response.json()
    } catch (error) {
      if (attempt === 2) throw error
    }
  }
}

const number = value => Number(String(value ?? '').replace(/[,%$]/g, ''))
const compact = date => date.replaceAll('-', '')

async function pastPrices (symbol, size, today) {
  const from = `${Number(today.slice(0, 4)) - 1}1201`
  const url = `https://ts-api.cnbc.com/harmony/app/bars/${encodeURIComponent(symbol)}/${size}/${from}000000/${compact(today)}235959/adjusted/EST5EDT.json`
  return ((await getJson(url)).barData?.priceBars || [])
    .map(bar => ({ date: bar.tradeTime.slice(0, 8), hour: Number(bar.tradeTime.slice(8, 10)), close: number(bar.close) }))
    .filter(bar => bar.close > 0)
}

// One price per day out of hourly prices: the last one up to the closing hour.
export function closesFromHours (bars, closeHour) {
  return [...new Map(bars.filter(bar => bar.hour <= closeHour).map(bar => [bar.date, { date: bar.date, close: bar.close }])).values()]
}

// The daily list for oil is sometimes empty. The hourly one goes back about three months.
async function dailyCloses ({ symbol, closeHour }, today) {
  const days = await pastPrices(symbol, '1D', today)
  return days.length || !closeHour ? days : closesFromHours(await pastPrices(symbol, '1H', today), closeHour)
}

// Oil and gold quotes carry the official last close, which beats one from the list.
export function withOfficialClose (closes, quote) {
  const close = number(quote?.settlePrice)
  if (!quote?.settleDate || !(close > 0)) return closes
  const date = compact(quote.settleDate)
  return [...closes.filter(bar => bar.date !== date), { date, close }].sort((a, b) => a.date.localeCompare(b.date))
}

// "+1.2%", or "+0.03 points" for an interest rate.
function formatChange (now, before, rate) {
  if (!(now > 0) || !(before > 0)) return '-'
  const value = rate ? now - before : (now / before - 1) * 100
  const text = Math.abs(value).toFixed(rate ? 2 : 1)
  const sign = Number(text) === 0 ? '' : value > 0 ? '+' : '−'
  return `${sign}${text}${rate ? ' points' : '%'}`
}

// Compares the move with this market's own usual day over the last three months.
function howBig (now, before, closes, rate) {
  const move = (a, b) => Math.abs(rate ? a - b : a / b - 1)
  const recent = closes.slice(-61)
  const usual = recent.slice(1).reduce((sum, bar, index) => sum + move(bar.close, recent[index].close), 0) / (recent.length - 1)
  if (!(usual > 0) || !(before > 0)) return ''
  const times = move(now, before) / usual
  if (times < 0.4) return 'barely moved'
  if (times < 1.5) return 'a normal day'
  if (times < 2.5) return 'more than usual'
  return 'a big move'
}

function fearLevel (value) {
  return value < 20 ? 'calm' : value < 30 ? 'nervous' : 'fear'
}

// Turns one quote and its past closes into one row of plain facts.
export function describeMarket (market, quote, closes, today) {
  const now = number(quote?.last)
  if (!(now > 0)) return null
  const day = String(quote.last_time || today).slice(0, 10)
  // Before a market opens, its last price already is the latest close, so
  // compare with the close before that one.
  const past = closes.filter(bar => bar.date < compact(day))
  const closeBefore = date => past.findLast(bar => bar.date <= compact(date))?.close
  const daysAgo = new Date(`${day}T12:00:00Z`)
  daysAgo.setUTCDate(daysAgo.getUTCDate() - 7)
  const before = past.at(-1)?.close
  const decimals = market.decimals ?? 0
  return {
    name: market.name,
    about: market.about,
    price: market.rate
      ? `${now.toFixed(2)}%`
      : (market.sign || '') + now.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }),
    day: formatChange(now, before, market.rate),
    date: day,
    week: formatChange(now, closeBefore(daysAgo.toISOString().slice(0, 10)), market.rate),
    year: formatChange(now, closeBefore(`${Number(day.slice(0, 4)) - 1}-12-31`), market.rate),
    size: market.fear ? fearLevel(now) : howBig(now, before, closes.filter(bar => bar.date < compact(day)), market.rate)
  }
}

// Returns { takenAt, rows }. Never throws: no prices must not mean no brief.
export async function scanMarkets (companies = []) {
  const takenAt = new Date().toISOString()
  const today = takenAt.slice(0, 10)
  const markets = [
    ...MARKETS,
    ...companies.filter(company => company.ticker).map(company => ({
      symbol: company.ticker, name: company.name, about: 'on your watchlist', decimals: 2, company: true
    }))
  ]
  try {
    const symbols = encodeURIComponent(markets.map(market => market.symbol).join('|'))
    const answer = await getJson(`https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=${symbols}&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json`)
    const quotes = new Map([answer.FormattedQuoteResult?.FormattedQuote].flat().filter(Boolean).map(quote => [quote.symbol, quote]))
    const rows = await Promise.all(markets.map(async market => {
      const quote = quotes.get(market.symbol)
      const closes = withOfficialClose(await dailyCloses(market, today).catch(() => []), quote)
      return describeMarket(market.company ? { ...market, sign: SIGNS[quote?.currencyCode] } : market, quote, closes, today)
    }))
    return { takenAt, rows: rows.filter(Boolean) }
  } catch (error) {
    console.warn(`Market prices are not available right now (${error.message}).`)
    return { takenAt, rows: [] }
  }
}

// "−0.2% Mon" when the price is not from today, "−0.2% 24 Dec" when it is old.
export function dayLabel (row, takenAt) {
  const taken = takenAt.slice(0, 10)
  if (row.date >= taken) return row.day
  const date = new Date(`${row.date}T12:00:00Z`)
  const age = (new Date(`${taken}T12:00:00Z`) - date) / 86400000
  const format = age < 6 ? { weekday: 'short' } : { day: 'numeric', month: 'short' }
  return `${row.day} (${date.toLocaleDateString('en-GB', { ...format, timeZone: 'UTC' })})`
}
