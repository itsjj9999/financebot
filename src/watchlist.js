#!/usr/bin/env node

// Lists, adds or removes the companies you follow.
import { resolve } from 'node:path'
import process from 'node:process'
import { newThesis, thesisPath } from './lib/learning.js'
import { root } from './lib/project.js'
import { exists, readJson, writeJson } from './lib/util.js'

const path = resolve(root, 'watchlist.json')
const [command = 'list', name, symbol = ''] = process.argv.slice(2)
const { companies } = await readJson(path, { companies: [] })
const matches = (company, wanted) => wanted &&
  [company.name, company.ticker].some(value => value && value.toLowerCase() === wanted.toLowerCase())

if (command === 'list') {
  console.log(companies.map(item => `${item.name}${item.ticker ? ` (${item.ticker})` : ''}`).join('\n') || 'Watchlist is empty.')
} else if (command === 'add' && name) {
  const company = { name, ticker: symbol.toUpperCase() }
  await writeJson(path, { companies: [...companies.filter(item => !matches(item, name) && !matches(item, symbol)), company] })
  if (!(await exists(thesisPath(company)))) await writeJson(thesisPath(company), newThesis(company))
  console.log(`You now follow ${name}${symbol ? ` (${company.ticker})` : ''}.`)
} else if (command === 'remove' && name) {
  const kept = companies.filter(item => !matches(item, name))
  await writeJson(path, { companies: kept })
  console.log(kept.length === companies.length ? 'No matching company found.' : `Removed ${name}.`)
} else {
  console.error('Usage: npm run watchlist -- list | add "Company Name" TICKER | remove TICKER')
  process.exitCode = 1
}
