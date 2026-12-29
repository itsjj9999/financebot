import { resolve } from 'node:path'
import { root } from './project.js'
import { readJson, writeJson } from './util.js'

const settingsPath = resolve(root, '.finance-video', 'settings.json')

export async function loadSettings () {
  const settings = await readJson(settingsPath, {})
  return {
    redditEnabled: settings.redditEnabled === true,
    // The saved AI ("claude" or "codex"), or null if it was never chosen.
    analysisEngine: ['claude', 'codex'].includes(settings.analysisEngine) ? settings.analysisEngine : null
  }
}

export async function saveSetting (key, value) {
  await writeJson(settingsPath, { ...await readJson(settingsPath, {}), [key]: value })
}
