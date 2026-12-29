#!/usr/bin/env node

// Turns the day's notes into one brief, a readable page and a PDF.
import { writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import process from 'node:process'
import { buildBackupBrief } from './lib/backup_brief.js'
import { renderDaily } from './lib/daily_page.js'
import { askAi, checkEngineLogin } from './lib/engine.js'
import { rememberPredictions, updateCompanyNotes } from './lib/learning.js'
import { dayLabel, scanMarkets } from './lib/markets.js'
import { makePdf } from './lib/pdf.js'
import { PLAIN_LANGUAGE } from './lib/plain_language.js'
import { briefPath, cardPath, itemsForBrief, latestDailyDate, loadCards, manifestPath, missedOn, paths, root } from './lib/project.js'
import { isMarketRelevant } from './lib/relevance.js'
import { reportDate, validateReportDate } from './lib/time.js'
import { readJson, writeJson } from './lib/util.js'

function parseArgs (argv) {
  const options = { force: false, local: false }
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--date') options.date = validateReportDate(argv[++index])
    else if (argv[index] === '--force') options.force = true
    else if (argv[index] === '--local') options.local = true
    else throw new Error(`Unknown argument: ${argv[index]}`)
  }
  return options
}

function writingTask (date, prices) {
  const newYork = new Date(prices?.takenAt || Date.now()).toLocaleString('en-GB', { weekday: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'America/New_York' })
  return `Write a short daily brief from the notes below. Today is ${date}.

${PLAIN_LANGUAGE}

What to trust:
- market_prices ${prices?.rows.length ? 'holds the real prices, read by a program a moment ago. Use it for every price and percentage it covers. If a note gives another number for the same thing, leave that number out. "last_day" is the change on the latest trading day. The prices were read on ' + newYork + ' New York time; US shares trade there from 9:30 to 16:00 on working days, so before 16:00 write "so far today" and never describe how the day ended' : 'is empty, so say who reported a price and when'}.
- Everything else must come from the notes. Do not add news, numbers or causes from memory. Plain background that everyone can check, such as which countries are in the EU or NATO, is fine.
- A reason only fits a price move of the same day. If a note from an earlier day explains an earlier move, name that day, and do not offer it as the reason for today's move.
- Every note has a "published" date. Do not call something new if it was published more than two days ago; give its date instead.
- Say "X says" for claims by one side of a conflict.
- If notes disagree about a number, say so and do not pick one.
- A claim is single-source only if no other note and no title in other_titles covers the same event.
- Reddit notes are hints about what people discuss. They never prove anything.
- If several outlets give different reasons for a price move, say so. Do not claim to know the reason.

- The reader never sees the notes, so do not mention them. Write "today's news items" instead.
- The President's Daily Brief is a podcast, not a government document. Call it a podcast.

What to choose:
- Merge reports about the same event. Put the most important first.
- The reader follows the companies in watched_companies. Mention them when the notes do.
- Leave a list empty when there is nothing worth saying.`
}

async function writeBrief ({ date, useful, others, missing, prices }) {
  await checkEngineLogin()
  const { companies } = await readJson(resolve(root, 'watchlist.json'), { companies: [] })
  console.log(`Writing the brief from ${useful.length} useful item(s)...`)
  return askAi({
    task: writingTask(date, prices),
    material: JSON.stringify({
      market_prices: (prices?.rows || []).map(row => ({
        market: `${row.name} (${row.about})`,
        price: row.price,
        last_day: dayLabel(row, prices.takenAt),
        past_7_days: row.week,
        this_year: row.year,
        compared_with_usual: row.size
      })),
      watched_companies: companies.map(company => company.name),
      notes: useful,
      other_titles: [...others.map(card => `${card.video.source}: ${card.video.title}`), ...missing],
      allowed_historical_episodes: await readJson(resolve(root, 'knowledge', 'historical-episodes.json'))
    }),
    format: await readJson(resolve(root, 'schemas', 'daily-brief.schema.json'))
  })
}

async function main () {
  const options = parseArgs(process.argv.slice(2))
  const date = options.date || await latestDailyDate()
  // Without AI there may be no finished list of notes yet, so look for them.
  const cards = options.local
    ? (await Promise.all((await itemsForBrief(date)).map(item => readJson(cardPath(item.day || date, item), null)))).filter(Boolean)
    : await loadCards(date)
  const useful = cards.filter(isMarketRelevant)
  const { failed = [] } = await readJson(manifestPath(date), {})
  const missing = [...await missedOn(date), ...failed]

  const file = briefPath(date)
  const saved = await readJson(file, null)
  if (!useful.length && !saved) throw new Error(`None of the ${cards.length} item(s) read for ${date} is useful for a market brief.`)
  const ids = useful.map(card => card.video.id).sort()
  // Write again when there is no brief yet, when it was only a backup, or when
  // there are notes it has not seen. Briefs from older versions stay as they are.
  const outdated = !saved || saved.fallback || (saved.made && ids.some(id => !saved.made.cards.includes(id)))

  let brief = saved
  if (useful.length && (options.force || outdated)) {
    const prices = date === reportDate()
      ? await scanMarkets((await readJson(resolve(root, 'watchlist.json'), { companies: [] })).companies)
      : saved?.prices
    try {
      if (options.local) throw new Error('you asked for a version without AI')
      const { answer, model } = await writeBrief({ date, useful, others: cards.filter(card => !useful.includes(card)), missing, prices })
      brief = answer
      console.log(`Written by ${model}.`)
    } catch (error) {
      console.warn(`No AI summary: ${error.message}`)
      if (saved && !saved.fallback) console.warn('Keeping the brief that was already there.')
      else brief = buildBackupBrief(useful)
    }
    if (brief !== saved) {
      Object.assign(brief, { date, prices, made: { at: new Date().toISOString(), cards: ids, read: cards.map(card => card.video.id) } })
      await writeJson(file, brief)
    }
  } else {
    console.log('Nothing new since the last brief, so only the page and the PDF are made again.')
  }

  const page = resolve(dirname(file), 'daily-market-brief.md')
  const pdf = resolve(paths.pdfRaports, 'daily raports', date, `daily-market-raport-${date}.pdf`)
  await writeFile(page, renderDaily({ ...brief, missing }), 'utf8')
  await makePdf(page, pdf)

  // Updated last and separately: a problem in a memory file must not cost a brief.
  for (const [what, update] of [['Predictions', () => rememberPredictions(brief)], ['Company notes', updateCompanyNotes]]) {
    await update().catch(error => console.warn(`${what} were not updated: ${error.message}`))
  }
  console.log(`\nBrief: ${page}\nPDF:   ${pdf}`)
}

main().catch(error => {
  console.error(`\nError: ${error.message}`)
  process.exitCode = 1
})
