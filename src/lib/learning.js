// The bot's memory: its own predictions, and notes about companies.
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { allCards, paths, root } from './project.js'
import { isMarketRelevant } from './relevance.js'
import { readJson, slugify, writeJson } from './util.js'

const journalPath = resolve(paths.learning, 'predictions.json')
const candidatesPath = resolve(paths.learning, 'research-candidates.json')
export const thesisPath = company => resolve(paths.learning, 'company-theses', `${slugify(company.ticker || company.name)}.json`)

// ---- Predictions ----

export const loadPredictions = async () => (await readJson(journalPath, { predictions: [] })).predictions
export const savePredictions = predictions => writeJson(journalPath, { predictions })

// Keeps the predictions printed in the brief, so the weekly review can check
// them when they are due. Writing a day's brief again replaces its open ones.
export async function rememberPredictions (brief) {
  const others = (await loadPredictions()).filter(item =>
    !(item.source === 'Daily brief' && item.created === brief.date && item.status === 'open'))
  const mine = (brief.predictions_to_watch || []).filter(item => item.due).map(item => ({
    id: createHash('sha256').update(`${brief.date}|${item.claim}`).digest('hex').slice(0, 16),
    created: brief.date,
    due: item.due,
    source: 'Daily brief',
    claim: item.claim,
    confirmingSignals: [item.confirming_signal],
    falsifyingSignals: [item.falsifying_signal],
    status: 'open',
    reviews: []
  }))
  await savePredictions([...others, ...mine.filter(item => !others.some(old => old.id === item.id))])
}

// ---- Companies ----

const NO_TICKER = /^(unknown|n\/?a\b.*|none|private.*|not .*|\W*)$/i
const COMPANY_ENDINGS = /\b(oyj|abp|corporation|corp|incorporated|inc|plc|limited|ltd|ag|sa|nv|se|company|co)\b/g

const ticker = company => NO_TICKER.test((company.ticker || '').trim()) ? '' : company.ticker.trim().toUpperCase()
const plainName = company => String(company.name).toLowerCase().replace(/[.,]/g, '').replace(COMPANY_ENDINGS, '').replace(/\s+/g, ' ').trim()

// "Nvidia", "NVIDIA Corp." and "NASDAQ: NVDA" are all the watched NVIDIA (NVDA).
export function isSameCompany (watched, mentioned) {
  const parts = ticker(mentioned).split(/[^A-Z0-9]+/).filter(Boolean)
  return (ticker(watched) && parts.includes(ticker(watched))) || plainName(watched) === plainName(mentioned)
}

// Rebuilt from all notes every time, so running the bot twice counts nothing twice.
export async function updateCompanyNotes () {
  const { companies: watchlist } = await readJson(resolve(root, 'watchlist.json'), { companies: [] })
  const mentions = (await allCards()).filter(isMarketRelevant).flatMap(card =>
    (card.companies || []).map(company => ({ card, company })))

  for (const watched of watchlist) {
    const thesis = await readJson(thesisPath(watched), newThesis(watched))
    const known = new Set(thesis.evidence.map(item => item.videoId))
    for (const { card, company } of mentions) {
      if (known.has(card.video.id) || !isSameCompany(watched, company)) continue
      known.add(card.video.id)
      thesis.evidence.push({
        date: card.day,
        source: card.video.source,
        videoId: card.video.id,
        videoTitle: card.video.title,
        direction: company.direction,
        why: company.why,
        thesisImpact: company.thesis_impact,
        metricsToWatch: company.metrics_to_watch || []
      })
    }
    thesis.evidence.sort((a, b) => a.date.localeCompare(b.date))
    await writeJson(thesisPath(watched), thesis)
  }

  const candidates = new Map()
  for (const { card, company } of mentions) {
    if (!['material', 'potentially_material'].includes(company.thesis_impact)) continue
    if (watchlist.some(watched => isSameCompany(watched, company))) continue
    const key = slugify(ticker(company) || plainName(company))
    const entry = candidates.get(key) || { key, name: company.name, ticker: ticker(company), videos: new Set(), reasons: [] }
    entry.videos.add(card.video.id)
    entry.lastSeen = card.day
    entry.reasons = [...new Set([...entry.reasons, company.why])].slice(-5)
    candidates.set(key, entry)
  }
  const companies = [...candidates.values()]
    .map(({ videos, ...entry }) => ({ ...entry, mentions: videos.size }))
    .sort((a, b) => b.mentions - a.mentions || b.lastSeen.localeCompare(a.lastSeen))
  await writeJson(candidatesPath, { companies })
}

export function newThesis (company) {
  return { name: company.name, ticker: company.ticker || '', status: 'watchlist', thesis: '', risks: [], invalidationConditions: [], evidence: [] }
}
