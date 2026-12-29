import './env.js'
import process from 'node:process'
import readline from 'node:readline/promises'
import { findProblems, readJsonAnswer } from './answer.js'
import { askClaude, checkClaudeLogin } from './claude.js'
import { askCodex, checkCodexLogin } from './codex.js'
import { loadSettings, saveSetting } from './settings.js'

const ENGINES = {
  claude: { name: 'Claude', ask: askClaude, checkLogin: checkClaudeLogin },
  codex: { name: 'Codex', ask: askCodex, checkLogin: checkCodexLogin }
}

async function chooseEngine () {
  // Runs without a keyboard (scheduled or piped) cannot ask, so they use Claude.
  if (!process.stdin.isTTY || !process.stdout.isTTY) return 'claude'
  const terminal = readline.createInterface({ input: process.stdin, output: process.stdout })
  try {
    console.log('\nWhich AI should read your sources and write the raports?')
    console.log('  1) Claude  (your Claude subscription)   [default]')
    console.log('  2) Codex   (your ChatGPT subscription)')
    return (await terminal.question('Choose 1 or 2: ')).trim() === '2' ? 'codex' : 'claude'
  } finally {
    terminal.close()
  }
}

// ANALYSIS_ENGINE wins, then the saved choice, then a question on the first run.
let chosen
async function engine () {
  chosen ??= (async () => {
    const wanted = (process.env.ANALYSIS_ENGINE || '').toLowerCase()
    if (ENGINES[wanted]) return ENGINES[wanted]
    const { analysisEngine } = await loadSettings()
    if (analysisEngine) return ENGINES[analysisEngine]
    const answer = await chooseEngine()
    await saveSetting('analysisEngine', answer)
    console.log(`Saved: ${ENGINES[answer].name}. Change it any time in .finance-video/settings.json.`)
    return ENGINES[answer]
  })()
  return chosen
}

export async function checkEngineLogin () {
  return (await engine()).checkLogin()
}

// Asks the AI for one JSON object in the given format. A bad answer gets one
// more try. Returns the checked object and the name of the model that wrote it.
export async function askAi ({ task, material, format }) {
  const { ask } = await engine()
  const question = `${task}

Answer with one JSON object in the format below and nothing else: start with "{" and end with "}".

<format>
${JSON.stringify(format)}
</format>

<source>
${material}
</source>`

  let problem = ''
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const { text, model } = await ask(problem
      ? `${question}\n\nYour previous answer could not be used: ${problem}. Send the complete JSON object again.`
      : question)
    const answer = readJsonAnswer(text)
    const problems = answer ? findProblems(answer, format) : ['it was not a JSON object']
    if (!problems.length) return { answer, model }
    problem = problems.slice(0, 5).join('; ')
  }
  throw new Error(`The AI answer was incomplete twice (${problem}).`)
}
