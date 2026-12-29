import './env.js'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { sleep, slugify } from './util.js'

const require = createRequire(import.meta.url)
const binary = require('youtube-dl-exec').constants.YOUTUBE_DL_PATH

// yt-dlp stops supporting old Python versions. The podcast tool brings a recent
// one, so use that when it is there instead of the computer's own.
const python = resolve(import.meta.dirname, '..', '..', '.venv-transcribe', 'bin', 'python')
const [program, firstArgs] = existsSync(python) ? [python, [binary]] : [binary, []]

// Optional: sign yt-dlp in to YouTube. Normally not needed. Nothing is stored
// in the repo; cookies are read from the browser or file when the bot runs.
//   YTDLP_COOKIES_FROM_BROWSER=chrome   (or "firefox", "chrome:Default", ...)
//   YTDLP_COOKIES_FILE=/path/to/cookies.txt
function authFlags () {
  const browser = process.env.YTDLP_COOKIES_FROM_BROWSER?.trim()
  const file = process.env.YTDLP_COOKIES_FILE?.trim()
  if (browser) return ['--cookies-from-browser', browser]
  return file ? ['--cookies', file] : []
}

// yt-dlp prints a Python-version warning first, which would hide the real
// reason. Prefer a "too many requests", then an ERROR line, then the last line.
function meaningfulError (stderr) {
  const lines = stderr.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  if (lines.some(line => /\b429\b|Too Many Requests/i.test(line))) return 'YouTube said "too many requests" (HTTP 429).'
  const errorLine = lines.find(line => /^ERROR:/i.test(line))
  if (errorLine) return errorLine.replace(/^ERROR:\s*/i, '')
  return lines.filter(line => !/deprecat|^WARNING/i.test(line)).at(-1) || lines.join(' ')
}

// When YouTube says "too many requests", wait twice and then move on. A skipped
// video is not marked as done, so the next run simply tries it again.
export async function withRetry (task, waits = [15, 45]) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await task()
    } catch (error) {
      if (!/\b429\b|Too Many Requests/i.test(error.message) || attempt >= waits.length) throw error
      console.log(`YouTube asked us to slow down. Waiting ${waits[attempt]} seconds...`)
      await sleep(waits[attempt])
    }
  }
}

export function ytdlp (args) {
  return withRetry(() => new Promise((resolvePromise, reject) => {
    const child = spawn(program, [
      ...firstArgs,
      ...authFlags(),
      '--no-warnings',
      '--js-runtimes', 'node',
      '--sleep-requests', '0.75',
      '--extractor-retries', '5',
      '--retry-sleep', 'extractor:exp=2:30',
      ...args
    ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', chunk => { stdout += chunk })
    child.stderr.on('data', chunk => { stderr += chunk })
    child.on('error', reject)
    child.on('close', code => {
      if (code === 0) resolvePromise(stdout)
      else reject(new Error(meaningfulError(stderr) || `yt-dlp exited with code ${code}`))
    })
  }))
}

function languageScore (code, wanted) {
  const [have, want] = [code.toLowerCase(), wanted.toLowerCase()]
  if (have === want) return 3
  if (have.startsWith(`${want}-`)) return 2
  if (want.startsWith(`${have}-`)) return 1
  return 0
}

// Picks the caption file to download: the creator's own captions first, then
// YouTube's record of what was really said. YouTube also lists machine
// translations under the same language code (for one Reuters clip "en" was
// Arabic turned back into English) and blocks those downloads after a few
// tries. Their address contains "tlang=", so they come last.
export function chooseTrack (metadata, wanted) {
  const found = []
  for (const [group, automatic] of [[metadata.subtitles, false], [metadata.automatic_captions, true]]) {
    for (const [language, formats] of Object.entries(group || {})) {
      const score = languageScore(language, wanted)
      if (!score) continue
      for (const format of formats || []) {
        if (format.ext !== 'json3' || !format.url) continue
        const translated = /[?&]tlang=/.test(format.url)
        const source = translated ? 'youtube-machine-translated' : automatic ? 'youtube-auto-generated' : 'creator-provided'
        found.push({ language, url: format.url, source, automatic, translated, score })
      }
    }
  }
  return found.sort((a, b) =>
    a.translated - b.translated || a.automatic - b.automatic || b.score - a.score)[0] || null
}

async function downloadCaptions (url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) })
  if (!response.ok) throw new Error(`YouTube answered HTTP ${response.status} for the caption file.`)
  const text = await response.text()
  if (!text.trim()) throw new Error('YouTube sent an empty caption file.')
  return JSON.parse(text)
}

function cleanText (text) {
  return text
    .replace(/\n/g, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

function parseJson3 (data) {
  const items = []
  for (const event of data.events || []) {
    if (!event.segs || event.tStartMs == null) continue
    const text = cleanText(event.segs.map(segment => segment.utf8 || '').join(''))
    if (!text || text === '[Music]' || text === '♪') continue
    items.push({
      start: Number(event.tStartMs) / 1000,
      end: (Number(event.tStartMs) + Number(event.dDurationMs || 0)) / 1000,
      text
    })
  }
  return items
}

function compactSegments (segments) {
  const output = []
  let current = null

  for (const segment of segments) {
    if (current && segment.text === current.lastText) continue
    if (!current) {
      current = { start: segment.start, end: segment.end, parts: [segment.text], lastText: segment.text }
      continue
    }

    const duration = segment.end - current.start
    const length = current.parts.join(' ').length
    const sentenceEnd = /[.!?]["']?$/.test(current.parts.at(-1))
    if (duration >= 35 || length >= 550 || (duration >= 18 && sentenceEnd)) {
      output.push(current)
      current = { start: segment.start, end: segment.end, parts: [segment.text], lastText: segment.text }
    } else {
      current.parts.push(segment.text)
      current.end = segment.end
      current.lastText = segment.text
    }
  }

  if (current) output.push(current)
  return output
}

function timestamp (seconds) {
  const total = Math.max(0, Math.floor(seconds))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  return hours
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
    : `${minutes}:${String(secs).padStart(2, '0')}`
}

function dateFromCompact (value) {
  if (!/^\d{8}$/.test(value || '')) return value || 'unknown'
  return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`
}

const STUDY_INSTRUCTIONS = `## Instructions for ChatGPT

Treat this transcript as the primary source for our discussion. Begin by producing:

1. A concise overview of the video's narrative.
2. The central financial or economic thesis.
3. The argument's progression from premise to conclusion.
4. Important claims, evidence, assumptions, and predictions.
5. The speaker's tone and framing: bullish, bearish, neutral, promotional, alarmist, or mixed.
6. Financial concepts I should learn to understand the video.
7. Plausible counterarguments and information that would verify or falsify the claims.

When answering later questions:

- Cite transcript timestamps using the links below.
- Separate what the speaker says from your own interpretation.
- Label facts, opinions, forecasts, and speculation.
- Explain finance terminology in plain language without oversimplifying it.
- Point out uncertainty, missing evidence, incentives, and possible bias.
- Do not present the video's claims as personalized financial advice.
- If the transcript does not support an answer, say so clearly.

`

const CAPTION_NOTES = {
  'creator-provided': '> **Caption quality:** Creator-provided captions were used.',
  'youtube-auto-generated': '> **Caption warning:** This file uses YouTube auto-generated captions, which may contain transcription errors.',
  'youtube-machine-translated': '> **Caption warning:** Only a machine translation was available. Treat names, numbers and quotes with care.'
}

function buildMarkdown ({ metadata, track, chunks, url, forChat }) {
  const page = metadata.webpage_url || url
  const transcript = chunks.map(chunk => {
    const link = `${page}${page.includes('?') ? '&' : '?'}t=${Math.floor(chunk.start)}s`
    return `**[${timestamp(chunk.start)}](${link})** ${chunk.parts.join(' ')}`
  }).join('\n\n')

  return `# ${metadata.title}

## Video information

- **Channel:** ${metadata.channel || metadata.uploader || 'Unknown'}
- **Published:** ${dateFromCompact(metadata.upload_date)}
- **Duration:** ${metadata.duration_string || timestamp(metadata.duration || 0)}
- **Language:** ${track.language}
- **Caption source:** ${track.source}
- **Video:** ${page}
- **Video ID:** ${metadata.id}

${CAPTION_NOTES[track.source]}

${forChat ? STUDY_INSTRUCTIONS : ''}## Timestamped transcript

${transcript}
`
}

// Downloads the captions of one YouTube video and saves them as a readable
// transcript. Used by cli.js (one video, with study instructions for a chat)
// and by sync_channel.js (the daily gathering).
export async function downloadTranscript ({ url, lang, outFolder, dateFolder = false, forChat = false }) {
  const metadata = JSON.parse(await ytdlp(['--dump-single-json', '--skip-download', '--no-playlist', url]))
  const track = chooseTrack(metadata, lang)
  if (!track) throw new Error(`This video has no captions in "${lang}".`)
  console.log(`Using ${track.source} captions: ${track.language}`)

  const segments = parseJson3(await withRetry(() => downloadCaptions(track.url)))
  if (!segments.length) throw new Error('The selected caption track was empty.')

  const channelFolder = slugify(metadata.channel || metadata.uploader || 'unknown-channel')
  const outputFolder = dateFolder
    ? resolve(outFolder, channelFolder, dateFromCompact(metadata.upload_date))
    : resolve(outFolder, channelFolder)
  const destination = join(outputFolder, `${slugify(metadata.title, 'video')}-${metadata.id}.md`)
  await mkdir(outputFolder, { recursive: true })
  await writeFile(destination, buildMarkdown({ metadata, track, chunks: compactSegments(segments), url, forChat }), 'utf8')
  return { destination, metadata, track }
}
