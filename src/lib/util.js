// Small helpers shared by every script.
import { spawn } from 'node:child_process'
import { access, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import process from 'node:process'

const root = resolve(import.meta.dirname, '..', '..')

export async function exists (path) {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

// A missing file gives the fallback. A broken file gives an error that names it.
export async function readJson (path, fallback) {
  let text
  try {
    text = await readFile(path, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT' && fallback !== undefined) return fallback
    throw error
  }
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new Error(`${path} is not valid JSON: ${error.message}`)
  }
}

// Writes a temporary file first and then swaps it in, so a run that is cut off
// halfway (closed lid, empty battery) cannot leave a half-written file behind.
export async function writeJson (path, value) {
  await mkdir(dirname(path), { recursive: true })
  const temporary = `${path}.${process.pid}.tmp`
  await writeFile(temporary, JSON.stringify(value, null, 2), 'utf8')
  await rename(temporary, path)
}

export function sleep (seconds) {
  return new Promise(resolvePromise => setTimeout(resolvePromise, seconds * 1000))
}

export function slugify (value, fallback = 'item') {
  return String(value)
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/[-\s]+/g, '-')
    .toLowerCase()
    .slice(0, 90) || fallback
}

// Runs another script from src/ and reports whether it succeeded.
export function runScript (script, args = []) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [resolve(root, 'src', script), ...args], {
      cwd: root,
      windowsHide: true,
      stdio: 'inherit'
    })
    child.on('error', reject)
    child.on('close', code => resolvePromise(code === 0))
  })
}

// Runs a task for every item, a few at a time, and keeps the original order.
export async function inParallel (items, limit, task) {
  const results = new Array(items.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++
      results[index] = await task(items[index])
    }
  }))
  return results
}
