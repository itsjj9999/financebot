#!/usr/bin/env node

import process from 'node:process'
import { MAX_NEWS_AGE, paths, portablePath, rememberCheck, rememberedItems, rememberItem } from './lib/project.js'
import { downloadTranscript, ytdlp } from './lib/transcript.js'
import { sleep } from './lib/util.js'

const HELP = `
Download the captions of new videos from one YouTube channel.

Usage:
  npm run sync:bloomberg
  node ./src/sync_channel.js [channel-url] [options]

Options:
  --limit <number>        How many of the newest uploads to look at (default: 10)
  --lang <code>           Caption language (default: en)
  --video-delay <sec>     Pause between videos (default: 3)
  --source-name <name>    Name to show while running
  --skip-title-keywords   JSON array or comma list of title words to skip
  --help                  Show this help

Finished videos are remembered in .finance-video/state.json and never
downloaded twice.
`.trim()

function parseArgs (argv) {
  const options = {
    channel: 'https://www.youtube.com/@markets/videos',
    limit: 10,
    lang: 'en',
    videoDelay: 3,
    skipTitleKeywords: []
  }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    if (value === '--help' || value === '-h') options.help = true
    else if (value === '--limit') options.limit = Number(argv[++index])
    else if (value === '--lang') options.lang = argv[++index]
    else if (value === '--video-delay') options.videoDelay = Number(argv[++index])
    else if (value === '--source-name') options.sourceName = argv[++index]
    else if (value === '--skip-title-keywords') options.skipTitleKeywords = parseKeywordList(argv[++index])
    else if (!value.startsWith('-')) options.channel = value
    else throw new Error(`Unknown argument: ${value}`)
  }
  if (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > 100) {
    throw new Error('--limit must be a whole number from 1 to 100.')
  }
  if (!Number.isFinite(options.videoDelay) || options.videoDelay < 0 || options.videoDelay > 300) {
    throw new Error('--video-delay must be between 0 and 300 seconds.')
  }
  return options
}

function parseKeywordList (value = '') {
  try {
    const parsed = JSON.parse(value)
    if (Array.isArray(parsed)) return parsed.map(item => String(item).trim()).filter(Boolean)
  } catch {
    // Not JSON: read it as a comma list.
  }
  return value.split(',').map(item => item.trim()).filter(Boolean)
}

// Whole words only, so "fans" does not also skip a video about "fansites".
function titleHasKeyword (title = '', keywords = []) {
  const words = ` ${title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `
  return keywords.some(keyword => words.includes(` ${keyword.toLowerCase()} `))
}

function reasonToSkip (entry, keywords) {
  if (titleHasKeyword(entry.title, keywords)) return 'the title is not about markets'
  const ageInDays = entry.timestamp ? (Date.now() / 1000 - entry.timestamp) / 86400 : 0
  return ageInDays > MAX_NEWS_AGE + 1 ? `older than ${MAX_NEWS_AGE} days` : ''
}

async function main () {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    console.log(HELP)
    return
  }

  const remembered = await rememberedItems(options.channel)
  const isDone = id => remembered[id] && !remembered[id].missedAt

  console.log(`Checking the newest ${options.limit} ${options.sourceName || 'channel'} uploads...`)
  const listing = await ytdlp([
    '--flat-playlist',
    '--dump-json',
    '--playlist-end', String(options.limit),
    '--extractor-args', 'youtubetab:approximate_date',
    options.channel
  ]).catch(async error => {
    await rememberCheck(options.channel, false)
    throw error
  })
  await rememberCheck(options.channel, true)
  const newest = listing.split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line))
  // Try failed videos again, also when newer ones pushed them off the list.
  const failedBefore = Object.entries(remembered)
    .filter(([id, item]) => item.missedAt && item.timestamp && !newest.some(entry => entry.id === id))
    .map(([id, item]) => ({ id, ...item }))
  const unseen = [...newest.filter(entry => entry.id && !isDone(entry.id)), ...failedBefore].reverse() // oldest first

  const wanted = []
  for (const entry of unseen) {
    const url = entry.url?.startsWith('http') ? entry.url : `https://www.youtube.com/watch?v=${entry.id}`
    const skipReason = reasonToSkip(entry, options.skipTitleKeywords)
    if (skipReason) {
      await rememberItem(options.channel, entry.id, { title: entry.title, url, skippedAt: new Date().toISOString(), skipReason })
      console.log(`Not needed: ${entry.title} (${skipReason})`)
    } else {
      wanted.push({ ...entry, url })
    }
  }
  console.log(wanted.length ? `Found ${wanted.length} new video(s).` : 'No new videos found.')

  let saved = 0
  for (const [index, entry] of wanted.entries()) {
    if (index > 0) await sleep(options.videoDelay * (0.75 + Math.random() * 0.5))
    console.log(`\nReading: ${entry.title || entry.id}`)
    try {
      const { destination } = await downloadTranscript({
        url: entry.url,
        lang: options.lang,
        outFolder: paths.rawText,
        dateFolder: true
      })
      // Saved after every video, so a run that is cut off loses nothing.
      await rememberItem(options.channel, entry.id, {
        title: entry.title,
        url: entry.url,
        transcript: portablePath(destination),
        syncedAt: new Date().toISOString()
      })
      saved += 1
    } catch (error) {
      await rememberItem(options.channel, entry.id, { title: entry.title, url: entry.url, timestamp: entry.timestamp, missedAt: new Date().toISOString() })
      console.error(`Skipped for now, will try again next run: ${error.message.split(/\r?\n/)[0]}`)
    }
  }
  console.log(`\nDone: ${saved} of ${wanted.length} new transcript(s) saved.`)
}

main().catch(error => {
  console.error(`\nError: ${error.message}`)
  process.exitCode = 1
})
