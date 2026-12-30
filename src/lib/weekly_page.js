// Turns a weekly review (JSON) into a readable page (Markdown).
import { priceTable } from './daily_page.js'
import { clean, shorten } from './text.js'

const VERDICTS = { supported: 'Right', challenged: 'Wrong', unresolved: 'Cannot tell yet', expired: 'Too late to tell' }

export function renderWeekly (review) {
  const section = (title, lines) => lines?.length ? [`## ${title}`, '', ...lines, ''] : []
  const bullets = items => (items || []).filter(Boolean).map(item => `- ${shorten(item)}`)
  const picture = review.regime || {}
  return [
    `# Week in review, up to ${review.week_ending}`,
    '',
    ...section('The week in five points', bullets(review.week_in_five_points)),
    ...section('Where the markets are now', priceTable(review.prices)),
    ...section('What really mattered', bullets(review.what_mattered)),
    ...section('What was mostly noise', bullets(review.what_was_noise)),
    ...section('How did the predictions do?', (review.prediction_scorecard || []).flatMap(item => [
      `- **${VERDICTS[item.status] || item.status}: ${clean(item.claim)}**`,
      `  - ${shorten(item.evidence)}`,
      ...(item.status === 'unresolved' ? [] : [`  - What it teaches: ${shorten(item.calibration_lesson)}`])
    ])),
    ...section('The big picture', [
      ['Is the economy growing?', picture.growth],
      ['Are prices rising?', picture.inflation],
      ['What does borrowing cost?', picture.rates],
      ['Is money easy to get?', picture.liquidity],
      ['Are investors brave or scared?', picture.risk_appetite]
    ].filter(([, answer]) => answer).map(([question, answer]) => `- **${question}** ${shorten(answer)}`)),
    ...section('Compared with history', bullets(review.historical_update)),
    ...section('Lessons', bullets(review.lessons)),
    ...section('What to watch next week', bullets(review.next_week))
  ].join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}
