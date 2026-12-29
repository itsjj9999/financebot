import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'

const src = resolve(import.meta.dirname, '..', 'src')

test('every script can be read by Node', () => {
  for (const file of readdirSync(src, { recursive: true }).filter(name => name.endsWith('.js'))) {
    const { status, stderr } = spawnSync(process.execPath, ['--check', resolve(src, file)], { encoding: 'utf8' })
    assert.equal(status, 0, `${file}: ${stderr}`)
  }
})

test('commands start and show their help', () => {
  for (const file of ['cli.js', 'daily.js', 'sync_all.js', 'sync_channel.js', 'analyze.js', 'weekly_review.js']) {
    const { status, stderr } = spawnSync(process.execPath, [resolve(src, file), '--help'], { encoding: 'utf8' })
    assert.equal(status, 0, `${file}: ${stderr}`)
  }
})
