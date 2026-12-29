#!/usr/bin/env node

// Reads what was already gathered and writes the brief and the PDF.
// Never downloads news. Used by "npm run raport", "npm run analyze" and "npm run daily".
import process from 'node:process'
import { runScript } from './lib/util.js'

const args = process.argv.slice(2)

if (args.includes('--help') || args.includes('-h')) {
  console.log(`Usage: npm run raport -- [--date YYYY-MM-DD] [--force] [--local]

Builds the brief and the PDF from news that was already gathered.
--force  read every source again and write the brief again
--local  do not use the AI: make a rough list from the notes already on disk`)
} else {
  try {
    const ready = args.includes('--local') || await runScript('analyze_videos.js', args)
    if (!ready || !(await runScript('analyze_daily.js', args))) process.exitCode = 1
  } catch (error) {
    console.error(`\nError: ${error.message}`)
    process.exitCode = 1
  }
}
