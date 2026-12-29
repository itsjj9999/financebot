import './env.js'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'

const root = resolve(import.meta.dirname, '..', '..')
const codexEntry = resolve(root, 'node_modules', '@openai', 'codex', 'bin', 'codex.js')

function runCodex (args, { input, stdio }) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [codexEntry, ...args], { cwd: root, windowsHide: true, stdio })
    child.stdin?.on('error', () => {}) // Codex stopped early; its exit code follows below.
    child.on('error', reject)
    child.on('close', resolvePromise)
    if (input !== undefined) child.stdin.end(input)
  })
}

export async function checkCodexLogin () {
  if (await runCodex(['login', 'status'], { stdio: 'ignore' }) !== 0) {
    throw new Error('Codex is not signed in. Run "npx codex login" once, complete the browser login, then try again.')
  }
}

// Sends one question and returns the answer as text.
export async function askCodex (question) {
  const folder = await mkdtemp(join(tmpdir(), 'financebot-'))
  const output = join(folder, 'answer.json')
  try {
    const code = await runCodex([
      'exec',
      '--ephemeral',
      '--sandbox', 'read-only',
      '--skip-git-repo-check',
      '--output-last-message', output,
      '-' // read the question from stdin
    ], { input: question, stdio: ['pipe', 'inherit', 'inherit'] })
    if (code !== 0) throw new Error(`Codex stopped with code ${code}.`)
    return { text: await readFile(output, 'utf8'), model: 'Codex' }
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}
