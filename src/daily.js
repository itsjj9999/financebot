#!/usr/bin/env node

// The whole daily job: gather the news, let the AI read it, write the brief.
import process from 'node:process'
import { checkEngineLogin } from './lib/engine.js'
import { reportDate } from './lib/time.js'
import { runScript } from './lib/util.js'

const args = process.argv.slice(2)
const force = args.includes('--force') ? ['--force'] : []
const date = reportDate()

try {
  if (args.includes('--help') || args.includes('-h')) {
    console.log('Usage: npm run daily -- [--force] [any option of "npm run sync"]')
  } else {
    // Say it now, not after minutes of downloading. Gathering goes on, because
    // it needs no AI and news that is not saved today can be gone tomorrow.
    await checkEngineLogin().catch(error => console.warn(`\nWARNING: ${error.message}\nGathering the news anyway, so nothing is lost.`))
    const done = await runScript('sync_all.js', args.filter(value => value !== '--force')) &&
      await runScript('analyze.js', ['--date', date, ...force])
    if (!done) process.exitCode = 1
  }
} catch (error) {
  console.error(`\nError: ${error.message}`)
  process.exitCode = 1
}
