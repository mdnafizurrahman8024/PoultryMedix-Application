/**
 * Clinical-sign reader for Smart Disease Diagnosis (pure functions; Dart port: lib/ml/dx_signs.dart,
 * same golden cases in tests/fixtures/dxSignCases.json).
 *
 * Reads what a farmer wrote in English, Bangla or Banglish into sign codes from
 * src/data/dxSignLexicon.json, understands "no / not / নেই / না / nai", and scores the diseases whose
 * PoultryMedix reference entry lists those signs. No AI is involved, so it also works offline.
 * Any other language is translated into the same codes by the AI guardrail on the gateway.
 */

const DECOMPOSE = { '\u09dc': '\u09a1\u09bc', '\u09dd': '\u09a2\u09bc', '\u09df': '\u09af\u09bc' }
const fold = (value) => String(value || '').toLowerCase().replace(/[\u09dc\u09dd\u09df]/g, (c) => DECOMPOSE[c]).replace(/[\u200b-\u200d\ufeff'’`]/g, '')

/** Text → clauses → tokens. Clause marks stop a negation from reaching the next sign. */
export function tokenizeClauses(text) {
  return fold(text).split(/[.,;:!?।॥\n\r()|/]+/u)
    .map((clause) => clause.replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean))
    .filter((tokens) => tokens.length)
}

const wordMatches = (word, token) => (word.endsWith('*') ? token.startsWith(word.slice(0, -1)) : token === word)

const compiled = new WeakMap()
function compile(lexicon) {
  if (compiled.has(lexicon)) return compiled.get(lexicon)
  const groups = Object.fromEntries(Object.entries(lexicon.groups).map(([name, words]) => [name, words.map(fold)]))
  const alternatives = (word) => (word.startsWith('@') ? groups[word.slice(1)] || [] : [fold(word)])
  // A pattern is one phrase, or two phrases joined by "~" (near each other, any order).
  const pattern = (term) => term.split('~').map((side) => side.trim().split(/\s+/).map(alternatives))
  const result = {
    signs: lexicon.signs.map((sign) => ({ code: sign.code, patterns: sign.terms.map(pattern) })),
    names: Object.entries(lexicon.names).map(([slug, terms]) => ({ slug, patterns: terms.map(pattern) })),
    before: new Set(lexicon.negation.before.map(fold)),
    after: new Set(lexicon.negation.after.map(fold)),
    stop: new Set(lexicon.negation.stop.map(fold)),
    join: new Set(lexicon.negation.join.map(fold)),
    vaccine: lexicon.vaccine.map(fold),
    duck: lexicon.duckWords.map(fold),
    poultry: lexicon.poultryWords.map(pattern),
    health: lexicon.healthWords.map(pattern),
    other: lexicon.otherSubjects.map(pattern),
  }
  compiled.set(lexicon, result)
  return result
}

function phraseSpans(phrase, tokens) {
  const spans = []
  for (let start = 0; start + phrase.length <= tokens.length; start += 1) {
    if (phrase.every((words, i) => words.some((word) => wordMatches(word, tokens[start + i])))) spans.push([start, start + phrase.length - 1])
  }
  return spans
}

const NEAR = 4
function patternSpans(sides, tokens, join) {
  const first = phraseSpans(sides[0], tokens)
  if (sides.length === 1 || !first.length) return first
  const second = phraseSpans(sides[1], tokens)
  const spans = []
  for (const a of first) {
    for (const b of second) {
      const gap = a[1] < b[0] ? b[0] - a[1] : b[1] < a[0] ? a[0] - b[1] : 0
      // "droppings normal and red eyes": two things joined by "and" are not one sign.
      const between = tokens.slice(Math.min(a[1], b[1]) + 1, Math.max(a[0], b[0]))
      if (gap > 0 && gap <= NEAR && !between.some((token) => join.has(token))) spans.push([Math.min(a[0], b[0]), Math.max(a[1], b[1])])
    }
  }
  return spans
}

function isNegated([start, end], tokens, covered, lex) {
  for (let i = start - 1; i >= 0 && i >= start - 3; i -= 1) {
    if (lex.stop.has(tokens[i])) break
    if (lex.before.has(tokens[i]) && !covered.has(i)) return true
  }
  for (let i = end + 1; i < tokens.length && i <= end + 2; i += 1) {
    if (lex.stop.has(tokens[i])) break
    if (lex.after.has(tokens[i]) && !covered.has(i)) return true
  }
  return false
}

/**
 * Returns { present: [codes], absent: [codes], mentioned: [disease slugs], duck }.
 * mentioned: disease names the farmer wrote, except negated names and vaccine history.
 */
export function readSigns(lexicon, text) {
  const lex = compile(lexicon)
  const present = new Set()
  const absent = new Set()
  const mentioned = new Set()
  let duck = false
  for (const tokens of tokenizeClauses(text)) {
    if (tokens.some((token) => lex.duck.some((word) => wordMatches(word, token)))) duck = true
    const hits = lex.signs.flatMap(({ code, patterns }) => patterns.flatMap((sides) => patternSpans(sides, tokens, lex.join).map((span) => ({ code, span }))))
    // A negation word that belongs to a sign itself ("not eating", "খায় না") negates nothing else.
    const covered = new Set()
    for (const { span } of hits) for (let i = span[0]; i <= span[1]; i += 1) if (lex.before.has(tokens[i]) || lex.after.has(tokens[i])) covered.add(i)
    for (const { code, span } of hits) (isNegated(span, tokens, covered, lex) ? absent : present).add(code)
    for (const { slug, patterns } of lex.names) {
      for (const span of patterns.flatMap((sides) => patternSpans(sides, tokens, lex.join))) {
        const nearVaccine = tokens.some((token, i) => i >= span[0] - 4 && i <= span[1] + 4 && lex.vaccine.some((word) => wordMatches(word, token)))
        if (!nearVaccine && !isNegated(span, tokens, covered, lex)) mentioned.add(slug)
      }
    }
  }
  for (const code of present) absent.delete(code)
  return { present: [...present], absent: [...absent], mentioned: [...mentioned], duck }
}

const FOREIGN_LETTER = /[^\P{L}\p{Script=Latin}\p{Script=Bengali}]/u

/**
 * Why a written text is not about birds: 'other_subject' (a person, another animal or a plant is named
 * and no bird: "my son has fever"), 'no_health' (no sign, bird or health word at all: "who won the
 * match"), or '' when it may be about birds. Signs without a bird word ("রক্ত পায়খানা") are fine, and
 * a script this reader does not know is never judged.
 */
export function offTopicReason(lexicon, text, read = readSigns(lexicon, text)) {
  const lex = compile(lexicon)
  const clauses = tokenizeClauses(text)
  if (!clauses.length) return ''
  const names = (patterns) => clauses.some((tokens) => patterns.some((sides) => patternSpans(sides, tokens, lex.join).length))
  if (names(lex.poultry)) return ''
  if (names(lex.other)) return 'other_subject'
  if (read.present.length || read.absent.length || read.mentioned.length || FOREIGN_LETTER.test(text)) return ''
  return names(lex.health) ? '' : 'no_health'
}

/** Sign codes written in a prescription or contribution; "no diarrhoea" does not count. No free text is kept. */
export function signCodesOf(lexicon, ...texts) {
  const words = texts.flat().map((part) => String(part || '').trim()).filter(Boolean)
  if (!lexicon || !words.length) return []
  // A tapped sign is the label itself; the rest is read like a farmer's own words.
  const tapped = lexicon.signs.filter((sign) => words.some((word) => fold(word) === fold(sign.en) || fold(word) === fold(sign.bn))).map((sign) => sign.code)
  return [...new Set([...tapped, ...readSigns(lexicon, words.join('\n')).present])].sort()
}

const CHICKEN = new Set(['broiler', 'layer', 'layer_laying', 'layer_non_laying', 'breeder', 'sonali'])

/** False when the reference says this species or age does not get the disease. */
export function fitsFlock(entry, { species = null, ageDays = null, duck = false } = {}) {
  const host = duck ? 'duck' : species
  if (entry.hosts && host && !entry.hosts.includes(host) && (CHICKEN.has(host) || host === 'duck')) return false
  if (entry.maxAgeDays && ageDays != null && ageDays > entry.maxAgeDays * 1.5) return false
  return true
}

/**
 * Diseases whose reference signs match: [{ slug, weight, keyCount, signs: [codes], score }], best
 * first. A key sign weighs 2, a general sign 1; one general sign alone names no disease. The score
 * (0–0.9) only orders the list: it is a sign match, never a probability.
 */
export function scoreSigns(lexicon, { present = [], absent = [], mentioned = [] }, flock = {}) {
  const has = new Set(present)
  const missing = new Set(absent)
  const out = []
  for (const [slug, entry] of Object.entries(lexicon.diseases)) {
    if (!fitsFlock(entry, flock)) continue
    const key = entry.key.filter((code) => has.has(code))
    const other = entry.other.filter((code) => has.has(code))
    const weight = key.length * 2 + other.length - entry.key.filter((code) => missing.has(code)).length
    const named = mentioned.includes(slug)
    if (weight < 2 && !named) continue
    const w = Math.max(weight, named ? 1 : 0)
    out.push({ slug, weight: w, keyCount: key.length, signs: [...key, ...other], named, score: Math.round(Math.min(0.9, 0.35 + 0.1 * w) * 100) / 100 })
  }
  return out.sort((a, b) => b.weight - a.weight || b.keyCount - a.keyCount || a.slug.localeCompare(b.slug)).slice(0, 5)
}

export function signLabel(lexicon, code, language = 'en') {
  const sign = lexicon.signs.find((item) => item.code === code)
  return sign ? sign[language === 'bn' ? 'bn' : 'en'] : code
}

/** Up to `limit` follow-up questions on topics the farmer has not described yet. */
export function followUpQuestions(lexicon, { present = [], absent = [] }, limit = 3) {
  const known = new Set([...present, ...absent])
  return lexicon.questions.filter((q) => !q.covers.some((code) => known.has(code))).slice(0, limit).map(({ code, en, bn }) => ({ code, en, bn }))
}
