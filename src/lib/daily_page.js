// Turns a brief (JSON) into a readable page (Markdown). Page one is the
// short version, the pages after it hold the details. Empty sections are left out.
import { dayLabel } from './markets.js'
import { clean, shorten } from './text.js'

const list = value => (Array.isArray(value) ? value : []).filter(Boolean)
const bullets = (items, max = 5, indent = '') => list(items).slice(0, max).map(item => `${indent}- ${shorten(item)}`)
const label = value => clean(value).replace(/[.:;,]+$/, '')
const full = value => shorten(value).replace(/([^.!?…])$/, '$1.')
const upper = text => text.charAt(0).toUpperCase() + text.slice(1)
const CONFIDENCE = { low: ' (weak evidence)', medium: ' (not fully confirmed)' }
const EFFECT = { winner: 'helped', loser: 'hurt', mixed: 'mixed', watch: 'keep an eye on' }

function section (title, lines) {
  return lines.length ? [`## ${title}`, '', ...lines, ''] : []
}

// A bold line with smaller lines under it. Left out when there are none.
function group (title, items, max) {
  const lines = bullets(items, max, '  ')
  return lines.length ? [`- **${title}:**`, ...lines] : []
}

function longDate (date) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
}

function intro (brief) {
  if (brief.fallback) return '> Backup version: the AI summary did not work, so these are the raw notes. Run the bot again to replace it.'
  if (!brief.made) return '> In a hurry? Read the bottom line. The first page is the short version.'
  const at = new Date(brief.made.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  return `> In a hurry? Read the bottom line. The first page is the short version. Written at ${at} from ${brief.made.cards.length} news items.`
}

export function priceTable (prices) {
  if (!prices) return []
  if (!prices.rows.length) return ['Prices were not available when this was written.', '']
  return [
    '| Market | Price | Last day | 7 days | This year | Is that a lot? | What it is |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...prices.rows.map(row => `| ${[row.name, row.price, dayLabel(row, prices.takenAt), row.week, row.year, row.size, row.about].join(' | ')} |`),
    '',
    '"Is that a lot?" compares the latest move with how much that market usually moves.',
    ''
  ]
}

function story (item) {
  return [
    `- **${label(item.headline)}${CONFIDENCE[item.confidence] || ''}.** ${full(item.what_happened)}`,
    ...(item.why_it_matters ? [`  - **Why it matters:** ${shorten(item.why_it_matters)}`] : []),
    ...(item.everyday_meaning ? [`  - **For you:** ${shorten(item.everyday_meaning)}`] : [])
  ]
}

function market (item) {
  const why = item.cause_type === 'reported' ? 'Why' : 'Likely why'
  return `- **${label(item.asset)}:** ${full(item.move)} **${why}:** ${full(item.why)}`
}

function roboticsAndCyber (news) {
  if (!news) return []
  return [['Robotics', news.robotics], ['Cyberwarfare', news.cyberwarfare], ['Cyber incidents', news.cyber_incidents]]
    .flatMap(([title, items]) => list(items).length ? group(title, items, 3) : [`- **${title}:** nothing in today's sources.`])
}

function game (item) {
  return [
    `### ${label(item.story)}`,
    '',
    ...list(item.players).slice(0, 3).map(player =>
      `- **${upper(label(player.name))}.** Goal: ${full(player.wants)} Likely next: ${full(player.likely_move)}`),
    ...(item.what_changes_the_game ? [`- **This changes if:** ${shorten(item.what_changes_the_game)}`] : []),
    ''
  ]
}

function idea (lab) {
  if (!lab?.thesis) return []
  return [
    ...(lab.style === 'avoid' ? ['- **Verdict:** do nothing with this for now.'] : []),
    `- **The idea:** ${shorten(lab.thesis)}`,
    ...(lab.why_not_to_trade ? [`- **Why not to act on it:** ${shorten(lab.why_not_to_trade)}`] : []),
    ...group('It would look right if', lab.confirmation_required, 2),
    ...group('It would look wrong if', lab.invalidation, 2)
  ]
}

function comparison (item) {
  return [
    `- **${label(item.current_story)} compared with ${label(item.episode)}**`,
    ...bullets(list(item.similarities).slice(0, 1).map(text => `Similar: ${text}`), 1, '  '),
    ...bullets(list(item.differences).slice(0, 1).map(text => `Different: ${text}`), 1, '  ')
  ]
}

function prediction (item) {
  const due = item.due ? ` (check on ${new Date(`${item.due}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })})` : ''
  return [
    `- **${label(item.claim)}${due}**`,
    ...(item.confirming_signal ? [`  - Right if: ${shorten(item.confirming_signal)}`] : []),
    ...(item.falsifying_signal ? [`  - Wrong if: ${shorten(item.falsifying_signal)}`] : [])
  ]
}

export function renderDaily (brief) {
  const investor = brief.long_term_investor || {}
  const sources = brief.consensus_disagreement || {}
  const lesson = brief.daily_lesson
  return [
    `# Market brief, ${longDate(brief.date)}`,
    '',
    intro(brief),
    '',
    ...section('Bottom line', bullets(brief.sixty_second_summary, 3)),
    ...section('How the markets are doing', [...priceTable(brief.prices), ...(brief.market_summary ? [shorten(brief.market_summary, 90)] : [])]),
    ...section('What happened', list(brief.main_stories).flatMap(story)),
    '---',
    '',
    ...section('Why prices moved', list(brief.markets).slice(0, 5).map(market)),
    ...section('Who is affected', list(brief.winners_losers).slice(0, 5).map(item => `- **${label(item.name)} (${EFFECT[item.direction] || item.direction}):** ${shorten(item.reason)}`)),
    ...section('Does this matter in the long run?', [
      ...(investor.no_action_case ? [`- **Do I need to do anything?** ${shorten(investor.no_action_case)}`] : []),
      ...group('May still matter in a year', investor.what_changed, 3),
      ...group('Risks to watch', investor.portfolio_risks, 3),
      ...group('Check next', investor.research_tasks, 3)
    ]),
    ...section('Robotics and cyber', roboticsAndCyber(brief.robotics_cyber)),
    ...section('Who wants what?', list(brief.game_theory).slice(0, 2).flatMap(game)),
    ...section('One idea to learn from (not advice)', idea(brief.strategy_lab)),
    ...section('Seen this before?', list(brief.historical_analogues).slice(0, 2).flatMap(comparison)),
    ...section('How sure is this?', [
      ...group('Several sources agree', sources.agreement, 2),
      ...group('Sources disagree', sources.disagreement, 3),
      ...group('Found in only one item, so treat as unconfirmed', sources.single_source_claims, 6),
      ...group('Could not be read, so not in this brief', brief.missing, 20)
    ]),
    ...section('Learn one thing', lesson?.concept ? [`- **${label(lesson.concept)}:** ${shorten(lesson.explanation)}`, `- **Today:** ${shorten(lesson.today_example)}`] : []),
    ...section('Predictions to check later', list(brief.predictions_to_watch).slice(0, 4).flatMap(prediction))
  ].join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}
