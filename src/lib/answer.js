// Reads the JSON in an AI answer and checks that nothing is missing.

// Adds closing brackets the AI forgot at the very end. That one missing "}" once
// cost two whole podcasts.
function closeBrackets (text) {
  const open = []
  let inText = false
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    if (inText) {
      if (character === '\\') index += 1
      else if (character === '"') inText = false
    } else if (character === '"') inText = true
    else if (character === '{') open.push('}')
    else if (character === '[') open.push(']')
    else if (character === '}' || character === ']') open.pop()
  }
  return text + open.reverse().join('')
}

export function readJsonAnswer (text) {
  const start = text.indexOf('{')
  if (start === -1) return null
  const body = text.slice(start).replace(/\s*```\s*$/, '')
  for (const candidate of [body, body.slice(0, body.lastIndexOf('}') + 1), closeBrackets(body)]) {
    try {
      return JSON.parse(candidate)
    } catch {}
  }
  return null
}

const typeOf = value => value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value

// Returns a list of problems; an empty list means the answer is complete.
// Lists that are too long are simply shortened.
export function findProblems (value, format, where = 'answer') {
  const wanted = format.type === 'integer' ? 'number' : format.type
  if (wanted && typeOf(value) !== wanted) return [`${where} should be ${format.type}`]
  if (format.enum && !format.enum.includes(value)) return [`${where} should be one of: ${format.enum.join(', ')}`]
  if (format.pattern && !new RegExp(format.pattern).test(value)) return [`${where} should look like ${format.pattern}`]
  if (wanted === 'number' && (value < format.minimum || value > format.maximum)) return [`${where} is out of range`]
  if (wanted === 'array') {
    if (format.maxItems) value.splice(format.maxItems)
    if (value.length < (format.minItems || 0)) return [`${where} needs at least ${format.minItems} item(s)`]
    return value.flatMap((item, index) => findProblems(item, format.items || {}, `${where}[${index}]`))
  }
  if (wanted === 'object') {
    const missing = (format.required || []).filter(key => value[key] === undefined).map(key => `${where}.${key} is missing`)
    const inside = Object.entries(format.properties || {})
      .filter(([key]) => value[key] !== undefined)
      .flatMap(([key, rule]) => findProblems(value[key], rule, `${where}.${key}`))
    return [...missing, ...inside]
  }
  return []
}
