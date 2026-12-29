#!/usr/bin/env node

// Starts the Python tool that downloads new podcast episodes and writes them out.
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import process from 'node:process'
import { root } from './lib/project.js'
import { reportDate, validateReportDate } from './lib/time.js'
import { exists } from './lib/util.js'

const options = { date: reportDate(), model: 'base.en', force: [] }
const args = process.argv.slice(2)
try {
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--date') options.date = validateReportDate(args[++index])
    else if (args[index] === '--podcast-model') options.model = args[++index]
    else if (args[index] === '--force') options.force = ['--force']
    else throw new Error('Usage: npm run sync:podcasts -- [--date YYYY-MM-DD] [--force] [--podcast-model base.en|small.en|medium.en]')
  }
  const python = ['.venv-transcribe/bin/python', '.venv-transcribe/Scripts/python.exe'].map(path => resolve(root, path))
  const found = await exists(python[0]) ? python[0] : await exists(python[1]) ? python[1] : null
  if (!found) throw new Error('The podcast tool is not set up yet. See "Setup" in README.md.')
  const { status } = spawnSync(found, [
    resolve(root, 'tools', 'sync_podcasts.py'), '--date', options.date, '--root', root, '--model', options.model, ...options.force
  ], { cwd: root, windowsHide: true, stdio: 'inherit' })
  process.exitCode = status ?? 1
} catch (error) {
  console.error(`\nError: ${error.message}`)
  process.exitCode = 1
}
