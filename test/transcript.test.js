import test from 'node:test'
import assert from 'node:assert/strict'
import { chooseTrack, withRetry } from '../src/lib/transcript.js'

const json3 = url => [{ ext: 'json3', url }]
const spoken = 'https://www.youtube.com/api/timedtext?lang=en&kind=asr'
const translated = 'https://www.youtube.com/api/timedtext?lang=ar&kind=asr&tlang=en'

test('what was really said wins over a machine translation back into English', () => {
  // This exact trap cost over an hour of waiting per run.
  const track = chooseTrack({ automatic_captions: { en: json3(translated), 'en-orig': json3(spoken) } }, 'en')
  assert.equal(track.url, spoken)
  assert.equal(track.source, 'youtube-auto-generated')
})

test('captions written by the maker of the video come first', () => {
  const track = chooseTrack({ subtitles: { 'en-GB': json3('maker') }, automatic_captions: { en: json3(spoken) } }, 'en')
  assert.equal(track.source, 'creator-provided')
})

test('a machine translation is only used when there is nothing else, and is labelled', () => {
  assert.equal(chooseTrack({ automatic_captions: { en: json3(translated) } }, 'en').source, 'youtube-machine-translated')
  assert.equal(chooseTrack({ automatic_captions: { de: json3(spoken) } }, 'en'), null)
})

test('after "too many requests" it waits twice and then moves on', async () => {
  let tries = 0
  await assert.rejects(withRetry(async () => { tries += 1; throw new Error('HTTP 429') }, [0, 0]), /429/)
  assert.equal(tries, 3)
  tries = 0
  await assert.rejects(withRetry(async () => { tries += 1; throw new Error('HTTP 404') }, [0, 0]), /404/)
  assert.equal(tries, 1)
})
