// Turns one of the bot's Markdown pages into a PDF.
import PDFDocument from 'pdfkit'
import { createWriteStream, existsSync } from 'node:fs'
import { mkdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { finished } from 'node:stream/promises'

// Arial can draw minus signs, arrows and letters such as ė or ł. The font
// inside the PDF library cannot, so it is only the fallback.
const FONTS = [
  ['/System/Library/Fonts/Supplemental', { regular: 'Arial.ttf', bold: 'Arial Bold.ttf', italic: 'Arial Italic.ttf' }],
  ['C:/Windows/Fonts', { regular: 'arial.ttf', bold: 'arialbd.ttf', italic: 'ariali.ttf' }]
]
const FALLBACK = { regular: 'Helvetica', bold: 'Helvetica-Bold', italic: 'Helvetica-Oblique' }
const COLORS = { title: '#102A43', heading: '#0F766E', text: '#243B53', quiet: '#64748B', line: '#D9E2EC', up: '#15803D', down: '#B91C1C' }
const LEFT = 48

function chooseFonts (doc) {
  const [folder, files] = FONTS.find(([folder, files]) => existsSync(join(folder, files.regular))) || []
  for (const style of Object.keys(FALLBACK)) doc.registerFont(style, folder ? join(folder, files[style]) : FALLBACK[style])
  return Boolean(folder)
}

// "**bold** and _italic_" becomes pieces that each have one style.
function pieces (text) {
  return text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .split(/(\*\*.+?\*\*|(?<![\p{L}\p{N}])_[^_]+_(?![\p{L}\p{N}]))/u)
    .filter(Boolean)
    .map(part => {
      if (/^\*\*.+\*\*$/.test(part)) return { style: 'bold', text: part.slice(2, -2) }
      if (/^_.+_$/.test(part)) return { style: 'italic', text: part.slice(1, -1) }
      return { style: 'regular', text: part }
    })
}

function write (doc, text, { x = LEFT, size = 9.6, color = COLORS.text, gap = 3, style, align } = {}) {
  const parts = pieces(text)
  const width = doc.page.width - LEFT - x
  parts.forEach((part, index) => {
    doc.font(style || part.style).fontSize(size).fillColor(color)
    const options = { width, align, lineGap: 1.2, continued: index < parts.length - 1 }
    if (index === 0) doc.text(part.text, x, doc.y, options)
    else doc.text(part.text, options)
  })
  doc.y += gap
}

function heading (doc, text, { size, color, before, after }) {
  // Never leave a heading alone at the bottom of a page.
  if (doc.y > doc.page.height - 120) doc.addPage()
  doc.y += before
  write(doc, text, { size, color, gap: after, style: 'bold' })
}

function bullet (doc, depth, text) {
  const x = LEFT + 6 + depth * 14
  // Start a new page here, so the dot and its text stay together.
  if (doc.y > doc.page.height - doc.page.margins.bottom - 14) doc.addPage()
  doc.circle(x, doc.y + 5.4, depth ? 1 : 1.5).fill(COLORS.quiet)
  write(doc, text, { x: x + 8, gap: depth ? 2 : 3 })
}

function table (doc, lines) {
  const rows = lines
    .filter(line => !/^\|[\s|:-]+\|$/.test(line))
    .map(line => line.slice(1, -1).split('|').map(cell => cell.trim()))
  doc.fontSize(8.2)
  doc.table({
    defaultStyle: { border: [0, 0, 0.5, 0], borderColor: COLORS.line, padding: [3, 4, 3, 0], textColor: COLORS.text },
    columnStyles: [98, 46, 72, 56, 58, 74, '*'],
    data: rows.map((row, index) => row.map((cell, column) => ({
      text: cell,
      font: { src: index === 0 || column === 0 ? 'bold' : 'regular' },
      ...(index === 0 && { textColor: COLORS.quiet }),
      // A higher interest rate or fear meter is not good news, so those get no color.
      ...(index > 0 && !row[0].startsWith('Fear') && /^\+.*%/.test(cell) && { textColor: COLORS.up }),
      ...(index > 0 && !row[0].startsWith('Fear') && /^−.*%/.test(cell) && { textColor: COLORS.down })
    })))
  })
  doc.x = LEFT
  doc.y += 6
}

function footer (doc, number, total) {
  doc.page.margins.bottom = 0 // otherwise writing down here would start a new page
  doc.font('regular').fontSize(8).fillColor(COLORS.quiet)
    .text(`Page ${number} of ${total}  |  For learning only, not financial advice`, LEFT, doc.page.height - 34, { align: 'center', width: doc.page.width - LEFT * 2, lineBreak: false })
}

export async function makePdf (input, output) {
  const lines = (await readFile(input, 'utf8')).split(/\r?\n/)
  await mkdir(dirname(output), { recursive: true })
  const title = lines.find(line => line.startsWith('# '))?.slice(2) || 'Market brief'
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 42, right: LEFT, bottom: 50, left: LEFT },
    bufferPages: true,
    info: { Title: title, Author: 'Finance Video' }
  })
  const file = createWriteStream(output)
  doc.pipe(file)
  const allLetters = chooseFonts(doc)

  for (let index = 0; index < lines.length; index += 1) {
    const line = allLetters ? lines[index] : lines[index].replaceAll('−', '-').replaceAll('…', '...')
    const listItem = line.match(/^(\s*)(?:[-*]|\d+\.)\s+(.+)$/)
    if (line.startsWith('|')) {
      const end = lines.findIndex((next, position) => position > index && !next.startsWith('|'))
      table(doc, lines.slice(index, end === -1 ? undefined : end))
      index = (end === -1 ? lines.length : end) - 1
    } else if (line.trim() === '---') {
      if (doc.bufferedPageRange().count === 1) doc.addPage() // when page one ran over, just go on
    } else if (line.startsWith('# ')) write(doc, line.slice(2), { size: 19, color: COLORS.title, gap: 4, style: 'bold', align: 'center' })
    else if (line.startsWith('## ')) heading(doc, line.slice(3), { size: 12.5, color: COLORS.heading, before: 7, after: 3 })
    else if (line.startsWith('### ')) heading(doc, line.slice(4), { size: 10.4, color: COLORS.title, before: 3, after: 2 })
    else if (line.startsWith('> ')) write(doc, line.slice(2), { size: 9, color: COLORS.quiet, style: 'italic', align: 'center' })
    else if (listItem) bullet(doc, Math.floor(listItem[1].length / 2), listItem[2])
    else if (line.trim()) write(doc, line)
  }

  const { start, count } = doc.bufferedPageRange()
  for (let page = 0; page < count; page += 1) {
    doc.switchToPage(start + page)
    footer(doc, page + 1, count)
  }
  doc.end()
  await finished(file)
}
