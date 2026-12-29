import test from 'node:test'
import assert from 'node:assert/strict'
import { findProblems, readJsonAnswer } from '../src/lib/answer.js'

test('JSON is found inside fences and small talk', () => {
  assert.deepEqual(readJsonAnswer('Here you go:\n```json\n{"a": 1}\n```'), { a: 1 })
  assert.deepEqual(readJsonAnswer('{"a": 1}\nHope this helps!'), { a: 1 })
  assert.equal(readJsonAnswer('Sorry, I cannot do that.'), null)
})

test('a forgotten closing bracket no longer costs a whole podcast', () => {
  assert.deepEqual(readJsonAnswer('{"a": {"b": ["x } y", "z"]}'), { a: { b: ['x } y', 'z'] } })
})

test('missing or wrong parts are named, long lists are shortened', () => {
  const format = {
    type: 'object',
    required: ['score', 'kind'],
    properties: {
      score: { type: 'integer', minimum: 0, maximum: 100 },
      kind: { type: 'string', enum: ['good', 'bad'] },
      list: { type: 'array', maxItems: 2, items: { type: 'string' } }
    }
  }
  assert.deepEqual(findProblems({ score: 5, kind: 'good' }, format), [])
  assert.deepEqual(findProblems({ score: 5 }, format), ['answer.kind is missing'])
  assert.equal(findProblems({ score: 500, kind: 'odd' }, format).length, 2)
  const answer = { score: 5, kind: 'bad', list: ['a', 'b', 'c'] }
  assert.deepEqual(findProblems(answer, format), [])
  assert.deepEqual(answer.list, ['a', 'b'])
})
