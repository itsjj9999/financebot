#!/usr/bin/env node

// Lets the AI read every gathered item and write a note file ("evidence card") for each.
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import process from 'node:process'
import { askAi, checkEngineLogin } from './lib/engine.js'
import { PLAIN_LANGUAGE } from './lib/plain_language.js'
import { briefPath, cardPath, isTooOld, itemsForBrief, latestDailyDate, manifestPath, MAX_NEWS_AGE, portablePath, root } from './lib/project.js'
import { isMarketRelevant } from './lib/relevance.js'
import { validateReportDate } from './lib/time.js'
import { exists, inParallel, readJson, writeJson } from './lib/util.js'

const AT_ONCE = 4
const MOST_ITEMS = 40 // every item uses a little of your AI subscription

function parseArgs (argv) {
  const options = { force: false }
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--force') options.force = true
    else if (argv[index] === '--date') options.date = validateReportDate(argv[++index])
    else throw new Error(`Unknown argument: ${argv[index]}`)
  }
  return options
}

const REDDIT_RULES = `
- This is a Reddit headline, not a checked news report. Leave facts, market_moves, forecasts, actors and companies empty, and say in "doubts" that it is unverified.`

function readingTask (item, date, watched) {
  return `Read one news item and write notes about it for a daily brief. Today is ${date}.

${PLAIN_LANGUAGE}

What to note:
- Use only what the item says. Never add names, numbers, tickers or events from memory.
- Keep numbers exactly as they were said, with what they are about.
- Automatic captions mishear names and numbers. If one looks wrong, say so in "doubts".
- Keep reported facts, opinions and forecasts apart.
- relevance.score runs from 0 to 100: how useful the item is for a brief about the economy, markets, companies, world events that move prices, robotics or cyber attacks. Below 40 means: leave it out. In that case write one sentence in summary and leave every other list empty, because nobody will read them.
- A real robotics development, a state-backed cyber operation or a named cyber incident counts as useful (60 or more), even without a link to markets.
- The reader follows ${watched || 'no company in particular'}. If the item says something about one of these, add it to companies.
- Leave a list empty when there is nothing to put in it.${item.sourceType === 'reddit' ? REDDIT_RULES : ''}

About the item: ${JSON.stringify({ title: item.title, source: item.source, published: item.published, captions: item.captionSource })}`
}

async function readItem (item, { date, force, format, watched }) {
  const file = cardPath(item.day || date, item)
  const saved = await readJson(file, null).catch(() => null) // a damaged file is made again
  if (!force && saved?.relevance && saved.video) return { file, card: saved }

  const transcript = (await readFile(item.transcript, 'utf8'))
    .replace(/## Instructions for ChatGPT[\s\S]*?(?=## Timestamped transcript)/, '') // in files from older versions
  const { answer, model } = await askAi({ task: readingTask(item, date, watched), material: transcript, format })
  const card = {
    video: { id: item.id, title: item.title, source: item.source, published: item.published, url: item.url },
    ...answer,
    readBy: model
  }
  await writeJson(file, card)
  return { file, card }
}

async function main () {
  const options = parseArgs(process.argv.slice(2))
  const date = options.date || await latestDailyDate()
  const brief = await readJson(briefPath(date), null)
  if (brief && !brief.made && !brief.fallback && !options.force) {
    console.log('This brief is from an older version and stays as it is. To write it again, add --force.')
    return
  }
  const items = await itemsForBrief(date)
  const old = items.filter(item => isTooOld(item.published, date))
  const newestFirst = items.filter(item => !old.includes(item)).sort((a, b) => (b.published || '').localeCompare(a.published || ''))
  let unread = 0
  const fresh = []
  for (const item of newestFirst) { // notes that are already on disk cost nothing, so they do not count
    if ((!options.force && await exists(cardPath(item.day || date, item))) || ++unread <= MOST_ITEMS) fresh.push(item)
  }
  if (old.length) console.log(`Left out ${old.length} item(s) published more than ${MAX_NEWS_AGE} days before ${date}.`)
  if (fresh.length < newestFirst.length) console.log(`Reading the newest ${fresh.length} of ${newestFirst.length} items.`)
  if (!fresh.length) throw new Error(`There is no fresh news for ${date}. Run "npm run sync" first.`)

  await checkEngineLogin()
  const { companies } = await readJson(resolve(root, 'watchlist.json'), { companies: [] })
  const settings = {
    date,
    force: options.force,
    format: await readJson(resolve(root, 'schemas', 'video-analysis.schema.json')),
    watched: companies.map(company => `${company.name} (${company.ticker})`).join(', ')
  }

  console.log(`Reading ${fresh.length} item(s), ${AT_ONCE} at a time...`)
  let count = 0
  let stopped = '' // why it makes no sense to ask the AI again
  const read = await inParallel(fresh, AT_ONCE, async item => {
    const failed = `${item.source}: ${item.title}`
    const earlier = cardPath(item.day || date, item)
    if (stopped) return await exists(earlier) ? { file: earlier } : { failed }
    try {
      const { file, card } = await readItem(item, settings)
      count += 1
      console.log(`${count}/${fresh.length} ${isMarketRelevant(card) ? 'useful    ' : 'not needed'} ${item.source}: ${item.title}`)
      return { file }
    } catch (error) {
      count += 1
      console.error(`${count}/${fresh.length} FAILED     ${failed}\n    ${error.message.split('\n')[0]}`)
      if (/signed in|log(ged)? ?in/i.test(error.message)) stopped = error.message.split('\n')[0]
      else if (/\blimit\b|credit/i.test(error.message)) stopped = 'Your AI subscription is at its limit. Run the bot again later.'
      // A failed second try must not throw away the notes that were already there.
      return await exists(earlier) ? { file: earlier } : { failed }
    }
  })

  const files = read.filter(result => result.file).map(result => portablePath(result.file))
  const failed = read.filter(result => result.failed).map(result => result.failed)
  if (stopped) console.log(`Stopped early. ${stopped} Everything gathered so far is kept.`)
  if (!files.length) throw new Error('The AI could not read any item. See the messages above.')
  await writeJson(manifestPath(date), { date, generatedAt: new Date().toISOString(), analyses: files, failed })
  if (failed.length) console.log(`${failed.length} item(s) could not be read. The next run tries them again.`)
}

main().catch(error => {
  console.error(`\nError: ${error.message}`)
  process.exitCode = 1
})
