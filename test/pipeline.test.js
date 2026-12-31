// Runs the real scripts in a temporary folder, with a stand-in for the Claude
// program. These are the ways the bot really lost news in 2026.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'

const project = resolve(import.meta.dirname, '..')
const DAY = '2026-12-02'
const CHANNEL = 'https://example.com/news'

// Answers every question with the smallest object that fits the format, and
// counts how often it was asked. AI_FAILS=brief makes it break on the daily
// brief, AI_FAILS=item on every item.
const STAND_IN = `#!/usr/bin/env node
import fs from 'node:fs'
if (process.argv[2] === 'auth' && process.env.AI_FAILS === 'signed-out') { console.log('{"loggedIn": false}'); process.exit(1) }
if (process.argv[2] === 'auth') { console.log('{"loggedIn": true}'); process.exit() }
const question = fs.readFileSync(0, 'utf8')
const isBrief = question.startsWith('Write a short daily brief')
fs.appendFileSync(process.env.AI_LOG, isBrief ? 'brief\\n' : 'item\\n')
if (process.env.AI_FAILS === 'expired') { console.log(JSON.stringify({ is_error: true, result: 'Not logged in \u00b7 Please run /login' })); process.exit(1) }
if (process.env.AI_FAILS === (isBrief ? 'brief' : 'item')) { console.log(JSON.stringify({ is_error: true, result: 'usage limit reached' })); process.exit(1) }
const format = JSON.parse(question.split('<format>')[1].split('</format>')[0])
const fill = rule => rule.enum ? rule.enum.at(-1)
  : rule.pattern ? '2026-12-09'
  : rule.type === 'object' ? Object.fromEntries(Object.entries(rule.properties).map(([key, value]) => [key, fill(value)]))
  : rule.type === 'array' ? Array.from({ length: rule.minItems || 1 }, () => fill(rule.items))
  : rule.type === 'integer' ? 80 : rule.type === 'boolean' ? true : 'Some text.'
console.log(JSON.stringify({ result: JSON.stringify(fill(format)), modelUsage: { 'stand-in': {} } }))
`

function setup () {
  const root = join(mkdtempSync(join(tmpdir(), 'financebot-')), 'bot')
  for (const folder of ['src', 'schemas', 'knowledge']) cpSync(join(project, folder), join(root, folder), { recursive: true })
  symlinkSync(join(project, 'node_modules'), join(root, 'node_modules'))
  writeFileSync(join(root, 'package.json'), '{"type": "module"}')
  writeFileSync(join(root, 'sources.json'), JSON.stringify([{ name: 'News', slug: 'news', type: 'youtube', url: CHANNEL }]))
  mkdirSync(join(root, '.finance-video'))
  mkdirSync(join(root, 'bin'))
  writeFileSync(join(root, 'bin', 'claude'), STAND_IN)
  chmodSync(join(root, 'bin', 'claude'), 0o755)
  return root
}

function gather (root, id, { published = DAY, day = DAY, record } = {}) {
  const statePath = join(root, '.finance-video', 'state.json')
  const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath)) : { channels: { [CHANNEL]: { processed: {} } } }
  const folder = join(root, '01 raw gathered text', 'news', day)
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, `${id}.md`), `# ${id}\n\n- **Published:** ${published}\n\n## Timestamped transcript\n\nText.\n`)
  state.channels[CHANNEL].processed[id] = record || { title: `Title ${id}`, url: '', transcript: join(folder, `${id}.md`), syncedAt: `${day}T12:00:00Z` }
  writeFileSync(statePath, JSON.stringify(state))
}

function run (root, { fails, args = [], date = DAY } = {}) {
  const log = join(root, 'ai.log')
  writeFileSync(log, '')
  const { status, stdout, stderr } = spawnSync(process.execPath, [join(root, 'src', 'analyze.js'), '--date', date, ...args], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${join(root, 'bin')}${delimiter}${process.env.PATH}`, ANALYSIS_ENGINE: 'claude', REPORT_TIME_ZONE: 'UTC', AI_LOG: log, AI_FAILS: fails || '' }
  })
  const file = join(root, '03 analysis and evidence', 'daily briefs', date, 'daily-market-brief')
  return {
    status,
    output: stdout + stderr,
    asked: readFileSync(log, 'utf8').split('\n').filter(Boolean),
    brief: existsSync(`${file}.json`) && JSON.parse(readFileSync(`${file}.json`)),
    page: existsSync(`${file}.md`) ? readFileSync(`${file}.md`, 'utf8') : ''
  }
}

const options = { skip: process.platform === 'win32' && 'the stand-in program needs macOS or Linux' }

test('a second run on the same day adds the new item and keeps the first', options, t => {
  const root = setup()
  t.after(() => rmSync(resolve(root, '..'), { recursive: true }))
  gather(root, 'first')
  const morning = run(root)
  assert.equal(morning.status, 0, morning.output)
  assert.deepEqual(morning.brief.made.cards, ['first'])

  gather(root, 'second')
  const evening = run(root)
  assert.deepEqual(evening.brief.made.cards, ['first', 'second'])
  assert.deepEqual(evening.asked, ['item', 'brief'], 'the first item is not read again')

  assert.deepEqual(run(root).asked, [], 'with nothing new the AI is not asked at all')
})

test('news from a day that was cut off goes into the next brief, old videos do not', options, t => {
  const root = setup()
  t.after(() => rmSync(resolve(root, '..'), { recursive: true }))
  gather(root, 'yesterday', { published: '2026-12-01', day: '2026-12-01' })
  gather(root, 'today')
  gather(root, 'ancient', { published: '2025-01-01' })
  assert.deepEqual(run(root).brief.made.cards, ['today', 'yesterday'])
})

test('when the AI fails, a good brief stays and a backup is replaced later', options, t => {
  const root = setup()
  t.after(() => rmSync(resolve(root, '..'), { recursive: true }))
  gather(root, 'first')
  const backup = run(root, { fails: 'brief' })
  assert.equal(backup.brief.fallback, true)
  assert.match(backup.page, /Backup version/)

  const good = run(root)
  assert.equal(good.brief.fallback, undefined)

  gather(root, 'second')
  assert.deepEqual(run(root, { fails: 'brief' }).brief, good.brief)
  assert.deepEqual(run(root).brief.made.cards, ['first', 'second'])
})

test('after the folder is moved, the same day still finds everything', options, t => {
  const before = setup()
  t.after(() => rmSync(resolve(before, '..'), { recursive: true }))
  gather(before, 'first')
  run(before)
  const root = join(before, '..', 'moved')
  renameSync(before, root)
  gather(root, 'second')
  assert.deepEqual(run(root).brief.made.cards, ['first', 'second'])
})

test('the brief says what could not be downloaded', options, t => {
  const root = setup()
  t.after(() => rmSync(resolve(root, '..'), { recursive: true }))
  gather(root, 'first')
  gather(root, 'lost', { record: { title: 'Big story', url: '', missedAt: `${DAY}T12:00:00Z` } })
  const { page, brief } = run(root)
  assert.match(page, /Could not be read, so not in this brief:\*\*\n\s+- News: Big story/)
  assert.deepEqual(brief.made.cards, ['first'])
  assert.doesNotMatch(page, /undefined|\[object/)
})

test('at the AI limit, notes from earlier that day still count', options, t => {
  const root = setup()
  t.after(() => rmSync(resolve(root, '..'), { recursive: true }))
  gather(root, 'first')
  gather(root, 'second')
  run(root)
  for (const id of ['a', 'b', 'c', 'd', 'e']) gather(root, id, { published: '2026-12-03' }) // newer, so read first
  const evening = run(root, { fails: 'item' })
  assert.deepEqual(evening.brief.made.cards, ['first', 'second'])
  assert.doesNotMatch(evening.page, /News: Title (first|second)/)
})

test('news behind a backup version is used the next day, news in a real brief is not', options, t => {
  const root = setup()
  t.after(() => rmSync(resolve(root, '..'), { recursive: true }))
  gather(root, 'monday')
  run(root, { fails: 'brief' })
  gather(root, 'tuesday', { day: '2026-12-03' })
  assert.deepEqual(run(root, { date: '2026-12-03' }).brief.made.cards, ['monday', 'tuesday'])
  gather(root, 'wednesday', { day: '2026-12-04' })
  assert.deepEqual(run(root, { date: '2026-12-04' }).brief.made.cards, ['wednesday'])
})

test('a missing or expired login is called that, and not a usage limit', options, t => {
  const root = setup()
  t.after(() => rmSync(resolve(root, '..'), { recursive: true }))
  for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) gather(root, id)
  for (const fails of ['signed-out', 'expired']) {
    const { status, output, brief } = run(root, { fails })
    assert.equal(status, 1)
    assert.match(output, /not signed in\. Run "claude auth login"/)
    assert.doesNotMatch(output, /at its limit/)
    assert.equal(brief, false)
  }
  assert.match(run(root, { fails: 'item' }).output, /at its limit/)
  assert.equal(run(root).brief.made.cards.length, 6, 'after signing in, nothing is lost')
})
