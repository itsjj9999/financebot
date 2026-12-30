import test from 'node:test'
import assert from 'node:assert/strict'
import { clean, sentences, shorten } from '../src/lib/text.js'

test('decimals and names with a dot do not end a sentence', () => {
  assert.deepEqual(sentences('Alibaba sold $10.2bn of bonds. It says the money is for AI.').length, 2)
  assert.deepEqual(sentences('The NSA under Gen. Joshua Rudd objected. Congress asked why.')[0], 'The NSA under Gen. Joshua Rudd objected.')
})

test('words and minus signs are never changed', () => {
  for (const text of [
    'surveillance material linked to the Chinese military',
    'Understand your exposure to a yen carry-trade unwind.',
    'why guidance drives the stock',
    '-2.3% on Monday',
    '−0.5% and .5% higher'
  ]) assert.equal(clean(text), text)
})

test('a denial after the accusation is not lost', () => {
  const text = 'Lawmakers say Nvidia\'s boss misled them about chip sales to China. He denies it. A public hearing is Thursday.'
  assert.equal(shorten(text), text)
})

test('only whole sentences are left out, and that is shown', () => {
  assert.equal(shorten('One two three. Four five six. Seven eight.', 6), 'One two three. Four five six. …')
  assert.equal(shorten('This single sentence is longer than the limit.', 3), 'This single sentence is longer than the limit.')
})
