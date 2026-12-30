import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { isSameCompany } from '../src/lib/learning.js'
import { isTooOld, localPath, portablePath, readHeader, root } from '../src/lib/project.js'
import { isMarketRelevant } from '../src/lib/relevance.js'
import { validateReportDate } from '../src/lib/time.js'

test('saved paths still work after the folder was moved, also from Windows', () => {
  const here = resolve(root, '01 raw gathered text', 'reuters', 'a.md')
  assert.equal(localPath('/Users/someone/old place/01 raw gathered text/reuters/a.md'), here)
  assert.equal(localPath('C:\\Users\\someone\\bot\\01 raw gathered text\\reuters\\a.md'), here)
  assert.equal(localPath(portablePath(here)), here)
})

test('old videos are not news, unknown dates are kept', () => {
  assert.equal(isTooOld('2025-06-30', '2026-09-10'), true)
  assert.equal(isTooOld('2026-12-25', '2026-12-29'), false)
  assert.equal(isTooOld('unknown', '2026-12-29'), false)
})

test('the header of a transcript is read', () => {
  const header = readHeader('# Title\n\n- **Published:** 2026-12-28\n- **Caption source:** local-podcast-transcription (base.en)\n')
  assert.deepEqual(header, { published: '2026-12-28', captionSource: 'local-podcast-transcription (base.en)', sourceType: 'podcast' })
})

test('a followed company is recognised in all its spellings, and only then', () => {
  const nvidia = { name: 'NVIDIA Corporation', ticker: 'NVDA' }
  for (const [name, ticker] of [['Nvidia', ''], ['NVIDIA Corp.', 'unknown'], ['Nvidia', 'NASDAQ: NVDA']]) assert.ok(isSameCompany(nvidia, { name, ticker }))
  assert.ok(isSameCompany({ name: 'Nokia Oyj', ticker: 'NOKIA' }, { name: 'Nokia', ticker: 'NOK' }))
  assert.ok(!isSameCompany({ name: 'American Airlines', ticker: 'AAL' }, { name: 'American Rare Earths', ticker: 'not stated in transcript' }))
  assert.ok(!isSameCompany({ name: 'Private Co', ticker: '' }, { name: 'Other', ticker: 'unknown' }))
})

test('a low score stays low, however often it is checked', () => {
  const card = { relevance: { score: 8, include: true } }
  assert.equal(isMarketRelevant(card), false)
  assert.equal(isMarketRelevant(card), false)
  assert.equal(isMarketRelevant({ relevance: { score: 60, include: true } }), true)
})

test('impossible dates are refused with a clear message', () => {
  assert.equal(validateReportDate('2026-12-29'), '2026-12-29')
  for (const bad of ['2026-12-32', '29-12-2026', undefined]) assert.throws(() => validateReportDate(bad), /real day/)
})
