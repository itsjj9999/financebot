import test from 'node:test'
import assert from 'node:assert/strict'
import { closesFromHours, dayLabel, describeMarket, withOfficialClose } from '../src/lib/markets.js'

const closes = [
  { date: '20251231', close: 100 }, { date: '20261221', close: 104 }, { date: '20261222', close: 105 },
  { date: '20261223', close: 106 }, { date: '20261224', close: 107 }, { date: '20261228', close: 108 }
]

test('a closed market is compared with the close before its last one', () => {
  // The feed says "UNCH" here, which means "not open yet", not "unchanged".
  const row = describeMarket({ name: 'Europe' }, { last: '108.00', change_pct: 'UNCH', last_time: '2026-12-28' }, closes, '2026-12-29')
  assert.equal(row.day, '+0.9%')
  assert.equal(row.week, '+3.8%')
  assert.equal(row.year, '+8.0%')
  assert.equal(dayLabel(row, '2026-12-29T06:00:00Z'), '+0.9% (Mon)')
})

test('a live market is compared with the last close', () => {
  const row = describeMarket({ name: 'Oil', sign: '$', decimals: 2 }, { last: '102.60', last_time: '2026-12-29T06:42:54.000+0100' }, closes, '2026-12-29')
  assert.equal(row.price, '$102.60')
  assert.equal(row.day, '−5.0%')
  assert.equal(dayLabel(row, '2026-12-29T06:00:00Z'), '−5.0%')
})

test('interest rates move in points, not percent', () => {
  const row = describeMarket({ name: 'Rate', rate: true }, { last: '5.064%', last_time: '2026-12-29' }, [{ date: '20261224', close: 5.028 }, { date: '20261228', close: 5.036 }], '2026-12-29')
  assert.equal(row.price, '5.06%')
  assert.equal(row.day, '+0.03 points')
})

test('an unknown symbol gives no row and missing history gives a dash', () => {
  assert.equal(describeMarket({ name: 'X' }, undefined, [], '2026-12-29'), null)
  assert.equal(describeMarket({ name: 'X' }, { last: '5', last_time: '2026-12-29' }, [], '2026-12-29').day, '-')
})

test('without daily prices, oil uses hourly prices and the official close', () => {
  // Real numbers from 31 December 2026, when the daily list for Brent was empty.
  const hours = [
    { date: '20261224', hour: 14, close: 90 }, { date: '20261224', hour: 20, close: 95 },
    { date: '20261230', hour: 13, close: 84 }, { date: '20261230', hour: 22, close: 87.35 }
  ]
  const closes = withOfficialClose(closesFromHours(hours, 14), { settlePrice: '84.32', settleDate: '2026-12-30' })
  assert.deepEqual(closes, [{ date: '20261224', close: 90 }, { date: '20261230', close: 84.32 }])
  const row = describeMarket({ name: 'Oil', sign: '$', decimals: 2 }, { last: '88.23', last_time: '2026-12-31T09:25:52.000+0100' }, closes, '2026-12-31')
  assert.equal(row.day, '+4.6%')
  assert.equal(row.week, '−2.0%')
  assert.equal(row.year, '-', 'the hourly list does not reach back to last year')
})

test('a quote without an official close changes nothing', () => {
  assert.equal(withOfficialClose(closes, { last: '108' }), closes)
})
