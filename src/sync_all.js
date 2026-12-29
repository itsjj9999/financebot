#!/usr/bin/env node

import { resolve } from 'node:path'
import process from 'node:process'
import { itemsForBrief, rememberCheck, root } from './lib/project.js'
import { loadSettings } from './lib/settings.js'
import { reportDate } from './lib/time.js'
import { readJson, runScript } from './lib/util.js'

const HELP = 'Usage: npm run sync -- [--limit 6] [--lang en] [--video-delay 3] [--podcast-model base.en] [--skip-podcasts] [--skip-reddit]'

function parseArgs (argv) {
  const options = { limit: '6', lang: 'en', videoDelay: '3', podcastModel: 'base.en', podcasts: true, reddit: true }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    if (value === '--limit') options.limit = argv[++index]
    else if (value === '--lang') options.lang = argv[++index]
    else if (value === '--video-delay') options.videoDelay = argv[++index]
    else if (value === '--podcast-model') options.podcastModel = argv[++index]
    else if (value === '--skip-podcasts') options.podcasts = false
    else if (value === '--skip-reddit') options.reddit = false
    else if (value === '--help' || value === '-h') options.help = true
    else throw new Error(`Unknown argument: ${value}\n${HELP}`)
  }
  return options
}

async function main () {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    console.log(HELP)
    return
  }

  const date = reportDate()
  const sources = await readJson(resolve(root, 'sources.json'))
  const { redditEnabled } = await loadSettings()
  // Podcasts first: they are the best daily summaries and take a few minutes.
  const steps = [
    options.podcasts && ['Podcasts', 'sync_podcasts.js', ['--date', date, '--podcast-model', options.podcastModel]],
    ...sources.filter(source => source.type === 'youtube').map(source => [source.name, 'sync_channel.js', [
      source.url,
      '--limit', options.limit,
      '--lang', options.lang,
      '--video-delay', options.videoDelay,
      '--source-name', source.name,
      '--skip-title-keywords', JSON.stringify(source.skipTitleKeywords || [])
    ]]),
    options.reddit && redditEnabled && ['Reddit', 'sync_reddit.js', ['--date', date]]
  ].filter(Boolean)

  const failed = []
  for (const [name, script, args] of steps) {
    console.log(`\n=== ${name} ===`)
    if (await runScript(script, args)) continue
    failed.push(name)
    // The podcast tool could not even start, so it could not write this down itself.
    if (name === 'Podcasts') for (const source of sources) if (source.type === 'podcast') await rememberCheck(source.url, false)
  }

  console.log('\n=== Gathering finished ===')
  const ready = (await itemsForBrief(date)).length
  if (failed.length) console.log(`Could not check: ${failed.join(', ')}. Is the internet connection working?`)
  console.log(ready ? `${ready} item(s) ready for the ${date} brief.` : `There is nothing to write a ${date} brief from yet.`)
  // One broken source must not cancel the brief. Only stop when there is nothing.
  if (!ready) process.exitCode = 1
}

main().catch(error => {
  console.error(`\nError: ${error.message}`)
  process.exitCode = 1
})
