#!/usr/bin/env node

// The whole daily job: gather the news, let the AI read it, write the brief.
import process from 'node:process'
import { reportDate } from './lib/time.js'
import { runScript } from './lib/util.js'

const args = process.argv.slice(2)
const force = args.includes('--force') ? ['--force'] : []
const date = reportDate()

try {
  if (args.includes('--help') || args.includes('-h')) {
    console.log('Usage: npm run daily -- [--force] [any option of "npm run sync"]')
  } else {
    const done = await runScript('sync_all.js', args.filter(value => value !== '--force')) &&
      await runScript('analyze.js', ['--date', date, ...force])
    if (!done) process.exitCode = 1
  }
} catch (error) {
  console.error(`\nError: ${error.message}`)
  process.exitCode = 1
}
