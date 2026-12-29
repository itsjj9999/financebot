import { readdir, readFile } from 'node:fs/promises'
import { basename, join, relative, resolve } from 'node:path'
import { dateInTimeZone, shiftDate } from './time.js'
import { exists, readJson, writeJson } from './util.js'

export const root = resolve(import.meta.dirname, '..', '..')

export const folderNames = {
  rawText: '01 raw gathered text',
  dailyBundles: '02 daily source bundles',
  analysis: '03 analysis and evidence',
  pdfRaports: '04 pdf raports',
  learning: '05 learning tracker'
}

export const paths = Object.fromEntries(
  Object.entries(folderNames).map(([key, name]) => [key, resolve(root, name)]))

const statePath = resolve(root, '.finance-video', 'state.json')
const cardsFolder = resolve(paths.analysis, 'evidence cards')

export const cardPath = (date, item) => resolve(cardsFolder, date, item.sourceSlug, `${item.id}.json`)
export const manifestPath = date => resolve(cardsFolder, date, 'manifest.json')
export const briefPath = date => resolve(paths.analysis, 'daily briefs', date, 'daily-market-brief.json')

// News older than this many days is not news any more.
export const MAX_NEWS_AGE = 4

// Saved records may hold a full path from another folder or even another
// computer. Keep only the part from "01 raw gathered text" (and so on) onward
// and look for it here, so moving the project never loses anything.
export function localPath (stored) {
  const parts = String(stored || '').split(/[\\/]+/)
  const start = parts.findLastIndex(part => Object.values(folderNames).includes(part))
  return start === -1 ? String(stored || '') : resolve(root, ...parts.slice(start))
}

export const portablePath = path => relative(root, path).split('\\').join('/')

// ---- What was gathered ----

export async function rememberedItems (channelUrl) {
  return (await readJson(statePath, { channels: {} })).channels[channelUrl]?.processed || {}
}

// Reads the file again before every save, so nothing another step wrote is lost.
async function updateChannel (channelUrl, change) {
  const state = await readJson(statePath, { channels: {} })
  change(state.channels[channelUrl] ??= { processed: {} })
  await writeJson(statePath, state)
}

export const rememberItem = (channelUrl, id, record) =>
  updateChannel(channelUrl, channel => { channel.processed[id] = record })

export const rememberCheck = (channelUrl, worked) =>
  updateChannel(channelUrl, channel => { channel.missedAt = worked ? undefined : new Date().toISOString() })

const loadSources = async () =>
  new Map((await readJson(resolve(root, 'sources.json'))).map(source => [source.url, source]))

// What could not be fetched on a day, so the brief can say what it is missing.
// A later run that does succeed takes it off this list.
export async function missedOn (date) {
  const { channels } = await readJson(statePath, { channels: {} })
  const sources = await loadSources()
  const missed = record => record.missedAt && dateInTimeZone(record.missedAt) === date
  return Object.entries(channels).flatMap(([url, channel]) => {
    const name = sources.get(url)?.name || url
    return [
      ...(missed(channel) ? [`everything new from ${name}`] : []),
      ...Object.values(channel.processed || {}).filter(missed).map(item => `${name}: ${item.title}`)
    ]
  })
}

async function gatheredItems () {
  const { channels } = await readJson(statePath, { channels: {} })
  const sources = await loadSources()
  const items = []
  for (const [url, channel] of Object.entries(channels)) {
    const source = sources.get(url) || { name: url, slug: 'unknown-source' }
    for (const [id, saved] of Object.entries(channel.processed || {})) {
      if (!saved.syncedAt || !saved.transcript) continue
      items.push({
        id,
        title: saved.title,
        source: source.name,
        sourceSlug: source.slug,
        url: saved.url,
        transcript: localPath(saved.transcript),
        // The day it counts for. A podcast fetched the next morning still
        // belongs to the day it came out.
        day: saved.published || dateInTimeZone(saved.syncedAt)
      })
    }
  }
  return items
}

export async function latestDailyDate () {
  const days = (await gatheredItems()).map(item => item.day).sort()
  if (!days.length) throw new Error('Nothing has been gathered yet. Run "npm run sync" first.')
  return days.at(-1)
}

async function usedInBrief (date) {
  const brief = await readJson(briefPath(date), null)
  if (!brief || brief.fallback) return [] // a backup version is not a real brief yet
  return brief.made?.read || (await readJson(manifestPath(date), { analyses: [] })).analyses.map(path => basename(localPath(path), '.json'))
}

// What the brief for a day is built from: everything gathered for that day,
// however many runs it took, plus anything from the three days before it that
// never reached a brief (because that run was cut off, for example).
export async function itemsForBrief (date) {
  const earlier = [1, 2, 3].map(days => shiftDate(date, -days))
  const used = new Set((await Promise.all(earlier.map(usedInBrief))).flat())
  const reddit = await readJson(resolve(paths.dailyBundles, date, 'reddit-sync-summary.json'), {})
  const wanted = [
    ...(await gatheredItems()).filter(item => item.day === date || (earlier.includes(item.day) && !used.has(item.id))),
    ...(reddit.created || []).map(item => ({ ...item, transcript: localPath(item.transcript) }))
  ]
  const found = []
  for (const item of wanted) {
    if (await exists(item.transcript)) found.push({ ...readHeader(await readFile(item.transcript, 'utf8')), ...item })
  }
  return found
}

// The facts at the top of a saved transcript.
export function readHeader (markdown) {
  const get = label => markdown.match(new RegExp(`^- \\*\\*${label}:\\*\\* (.+)$`, 'm'))?.[1].trim() || ''
  const captionSource = get('Caption source')
  return {
    published: get('Published'),
    captionSource,
    sourceType: get('Source type') || (captionSource.startsWith('local-podcast') ? 'podcast' : 'youtube')
  }
}

export function isTooOld (published, date) {
  return /^\d{4}-\d{2}-\d{2}$/.test(published || '') && published < shiftDate(date, -MAX_NEWS_AGE)
}

// ---- Evidence cards: the AI's notes, one file per item ----

export async function loadCards (date) {
  const { analyses } = await readJson(manifestPath(date), { analyses: [] })
  const files = []
  for (const path of analyses.map(localPath)) if (await exists(path)) files.push(path)
  if (files.length < analyses.length) console.warn(`${analyses.length - files.length} note file(s) for ${date} could not be found.`)
  return Promise.all(files.map(file => readJson(file)))
}

// Every card on disk, or only those saved on the given days.
export async function allCards (days) {
  const folders = (await exists(cardsFolder)) ? (await readdir(cardsFolder)).sort() : []
  const cards = []
  for (const day of folders.filter(name => /^\d{4}-\d{2}-\d{2}$/.test(name) && (!days || days.includes(name)))) {
    const files = (await readdir(join(cardsFolder, day), { recursive: true }))
      .filter(file => file.endsWith('.json') && basename(file) !== 'manifest.json')
    for (const file of files) cards.push({ ...await readJson(join(cardsFolder, day, file)), day })
  }
  return cards
}
