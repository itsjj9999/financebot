#!/usr/bin/env node

// Looks back at a week of briefs and checks the predictions that were due.
import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import process from 'node:process'
import { askAi, checkEngineLogin } from './lib/engine.js'
import { loadPredictions, savePredictions } from './lib/learning.js'
import { scanMarkets } from './lib/markets.js'
import { makePdf } from './lib/pdf.js'
import { PLAIN_LANGUAGE } from './lib/plain_language.js'
import { allCards, briefPath, paths, root } from './lib/project.js'
import { reportDate, shiftDate, validateReportDate } from './lib/time.js'
import { readJson, writeJson } from './lib/util.js'
import { renderWeekly } from './lib/weekly_page.js'

const HELP = `Usage: npm run weekly -- [--ending YYYY-MM-DD] [--since YYYY-MM-DD] [--force]

Reviews the seven days up to --ending (today if you leave it out).
With --since it reviews every day from that date on. Days without a brief are skipped.`

function parseArgs (argv) {
  const options = { ending: reportDate(), force: false }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    if (value === '--ending') options.ending = validateReportDate(argv[++index])
    else if (value === '--since') options.since = validateReportDate(argv[++index])
    else if (value === '--force') options.force = true
    else if (value === '--help' || value === '-h') options.help = true
    else throw new Error(`Unknown argument: ${value}`)
  }
  options.since ??= shiftDate(options.ending, -6)
  if (options.since > options.ending) throw new Error('--since must not be after --ending.')
  return options
}

function reviewTask (dates) {
  return `Look back at the period from ${dates[0]} to ${dates.at(-1)} using the daily briefs, notes and predictions below. Days without news were skipped.

${PLAIN_LANGUAGE}

Rules:
- Use only the material below. Do not add market data or events from memory. If market_prices is filled in, use it for current prices.
- Separate stories that lasted from stories that disappeared.
- prediction_scorecard: judge every prediction in due_predictions once and copy its "id" and "claim" unchanged. Use supported or challenged only when the material clearly shows it, otherwise unresolved. Repeating a prediction does not make it true.
- regime: one plain sentence per field about growth, inflation (are prices rising), rates (what borrowing costs), liquidity (is money easy to get) and risk_appetite (are investors brave or scared).
- Keep every point to one or two sentences.`
}

async function main () {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    console.log(HELP)
    return
  }
  const dates = []
  for (let date = options.since; date <= options.ending; date = shiftDate(date, 1)) dates.push(date)
  const briefs = (await Promise.all(dates.map(date => readJson(briefPath(date), null)))).filter(Boolean)
  if (!briefs.length) throw new Error(`There are no daily briefs between ${dates[0]} and ${options.ending}.`)

  const file = resolve(paths.analysis, 'weekly reviews', options.ending, 'weekly-market-review.json')
  let review = await readJson(file, null)
  if (options.force || !review?.prediction_scorecard) {
    await checkEngineLogin()
    const predictions = await loadPredictions()
    const due = predictions.filter(item => item.due <= options.ending && (item.due >= dates[0] || item.status === 'open'))
    const cards = (await allCards(dates)).filter(card => card.relevance?.include && card.relevance.score >= 60)
    const { companies } = await readJson(resolve(root, 'watchlist.json'), { companies: [] })
    const prices = options.ending === reportDate() ? await scanMarkets(companies) : null
    console.log(`Reviewing ${briefs.length} brief(s) and ${due.length} prediction(s) that were due...`)
    const { answer } = await askAi({
      task: reviewTask(dates),
      material: JSON.stringify({
        market_prices: prices?.rows || [],
        daily_briefs: briefs.map(({ prices, made, ...brief }) => brief),
        notes: cards.map(card => ({ ...card.video, summary: card.summary, market_moves: card.market_moves })),
        due_predictions: due.map(({ id, created, due, claim, confirmingSignals, falsifyingSignals }) => ({ id, created, due, claim, confirmingSignals, falsifyingSignals }))
      }),
      format: await readJson(resolve(root, 'schemas', 'weekly-review.schema.json'))
    })
    review = { ...answer, week_ending: options.ending, ...(prices && { prices }) }
    await writeJson(file, review)

    for (const item of predictions) {
      const score = due.includes(item) && review.prediction_scorecard.find(entry => entry.id === item.id)
      if (score) {
        item.status = score.status
        item.reviews = [...item.reviews.filter(entry => entry.date !== options.ending), {
          date: options.ending, status: score.status, evidence: score.evidence, calibrationLesson: score.calibration_lesson
        }]
      }
    }
    await savePredictions(predictions)
  } else {
    console.log(`The review up to ${options.ending} was made before, so only the page and the PDF are made again. Add --force to write it again.`)
  }

  const page = file.replace(/\.json$/, '.md')
  const pdf = resolve(paths.pdfRaports, 'weekly raports', options.ending, `weekly-market-raport-${options.ending}.pdf`)
  await writeFile(page, renderWeekly(review), 'utf8')
  await makePdf(page, pdf)
  console.log(`\nWeekly review: ${page}\nPDF:           ${pdf}`)
}

main().catch(error => {
  console.error(`\nError: ${error.message}`)
  process.exitCode = 1
})
