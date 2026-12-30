// Tidies spaces. Never changes words, numbers or minus signs.
export function clean (value) {
  return String(value ?? '').replace(/\s+/g, ' ').replace(/ ([,.;:!?])(?=\s|$)/g, '$1').trim()
}

// "Gen. Rudd", "No. 10" and "J. Smith" are not the end of a sentence.
const NOT_AN_END = /\b(?:Mr|Mrs|Ms|Dr|Gen|Sen|Rep|Gov|Lt|Col|St|No|vs|Inc|Corp|Co|Ltd|[A-Z])\.$/

export function sentences (value) {
  const result = []
  for (const part of clean(value).split(/(?<=[.!?]["'”’)]*)\s+(?=["'“‘(]*[\p{Lu}\d$€£¥])/u)) {
    if (result.length && NOT_AN_END.test(result.at(-1))) result[result.length - 1] += ` ${part}`
    else result.push(part)
  }
  return result
}

// A safety net against very long AI answers. Keeps whole sentences and shows
// "…" when something was left out. Never cuts inside a sentence.
export function shorten (value, maxWords = 60) {
  const all = sentences(value)
  let words = 0
  const kept = all.filter((sentence, index) => {
    words += sentence.split(' ').length
    return index === 0 || words <= maxWords
  })
  return kept.join(' ') + (kept.length < all.length ? ' …' : '')
}
