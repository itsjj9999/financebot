#!/usr/bin/env node

// Prints today's market prices in plain words. No AI, takes a few seconds.
import { resolve } from 'node:path'
import { dayLabel, scanMarkets } from './lib/markets.js'
import { root } from './lib/project.js'
import { readJson } from './lib/util.js'

const { companies } = await readJson(resolve(root, 'watchlist.json'), { companies: [] })
const { takenAt, rows } = await scanMarkets(companies)
if (rows.length) {
  console.log(`Prices at ${new Date(takenAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })} (your time)\n`)
  console.table(Object.fromEntries(rows.map(row => [row.name, {
    price: row.price,
    'last day': dayLabel(row, takenAt),
    '7 days': row.week,
    'this year': row.year,
    'is that a lot?': row.size,
    'what it is': row.about
  }])))
}
