#!/usr/bin/env node

// Makes a page and a PDF with everything collected about one company you follow.
import { mkdir, writeFile } from 'node:fs/promises'
import { basename, dirname, resolve } from 'node:path'
import process from 'node:process'
import { thesisPath, updateCompanyNotes } from './lib/learning.js'
import { makePdf } from './lib/pdf.js'
import { paths, root } from './lib/project.js'
import { readJson } from './lib/util.js'

const bullets = (items, fallback) => items?.length ? [items].flat().map(item => `- ${item}`) : [`- ${fallback}`]

function render (thesis) {
  return [
    `# ${thesis.name}${thesis.ticker ? ` (${thesis.ticker})` : ''}`,
    '',
    '## My reason to follow it',
    '',
    `- ${thesis.thesis || 'Not written yet. Add it in the folder "05 learning tracker/company-theses".'}`,
    '',
    '## Main risks',
    '',
    ...bullets(thesis.risks, 'Not written yet.'),
    '',
    '## What would prove me wrong',
    '',
    ...bullets(thesis.invalidationConditions, 'Not written yet.'),
    '',
    '## What the news said, newest first',
    '',
    ...bullets([...thesis.evidence].reverse().map(item =>
      `**${item.date}, ${item.direction}:** ${item.why} _${item.source}: ${item.videoTitle}_`), 'Nothing collected yet.')
  ].join('\n') + '\n'
}

async function main () {
  const wanted = process.argv.slice(2).join(' ').toLowerCase()
  if (!wanted) throw new Error('Usage: npm run company -- "Company Name or Ticker"')
  const { companies } = await readJson(resolve(root, 'watchlist.json'), { companies: [] })
  const company = companies.find(item => item.ticker?.toLowerCase() === wanted) ||
    companies.find(item => item.name.toLowerCase().includes(wanted))
  if (!company) throw new Error(`You do not follow "${wanted}" yet. Add it with: npm run watchlist -- add "Company Name" TICKER`)

  await updateCompanyNotes()
  const file = thesisPath(company)
  const stem = basename(file, '.json')
  const page = resolve(paths.analysis, 'company notes', `${stem}.md`)
  const pdf = resolve(paths.pdfRaports, 'company raports', `${stem}.pdf`)
  await mkdir(dirname(page), { recursive: true })
  await writeFile(page, render(await readJson(file)), 'utf8')
  await makePdf(page, pdf)
  console.log(`Page: ${page}\nPDF:  ${pdf}\nYour own notes go in: ${file}`)
}

main().catch(error => {
  console.error(`\nError: ${error.message}`)
  process.exitCode = 1
})
