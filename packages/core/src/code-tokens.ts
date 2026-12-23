/** A TypeScript file's tokens, read without running it: what moves a site's code is told by. Pure. */

export interface CodeToken {
  kind: 'word' | 'number' | 'string' | 'template' | 'regex' | 'punct'
  text: string
  start: number
  end: number
}

const SPACE = /(?:\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)+/y
const WORD = /[#@]?[\p{L}_$][\p{L}\p{N}_$]*/uy
const NUMBER = /\.?\d(?:[eE][+-]|[\w.])*/y
const STRING = /'(?:\\[\s\S]|[^'\\\n])*'|"(?:\\[\s\S]|[^"\\\n])*"/y
const REGEX = /\/(?![*/])(?:\\[^\n]|\[(?:\\[^\n]|[^\]\\\n])*\]|[^/\\[\n])+\/[a-z]*/y
const PUNCT = /=>|\.\.\.|\?\.(?!\d)|\?\?=?|&&=?|\|\|=?|[=!]==?|[<>]=|\+\+|--|[-+*/%&|^]=|[\s\S]/y
/** Words a value may follow, so a `/` after one opens a regular expression. */
const BEFORE_VALUE =
  /^(?:return|typeof|case|in|of|delete|void|throw|new|instanceof|do|else|yield|await|default)$/

/** The tokens, or undefined where the file cannot be read as plain TypeScript, as some JSX cannot. */
export function codeTokens(source: string): CodeToken[] | undefined {
  const out: CodeToken[] = []
  const opened: string[] = []
  let at = 0
  const take = (pattern: RegExp): string | undefined => {
    pattern.lastIndex = at
    return pattern.exec(source)?.[0]
  }
  const push = (kind: CodeToken['kind'], text: string) => {
    out.push({ kind, text, start: at, end: at + text.length })
    at += text.length
  }
  /** A template's words up to its end or the next `${`, whose braces are tokens. */
  const template = (from: number): boolean => {
    for (let n = from; n < source.length; n++) {
      if (source[n] === '\\') n++
      else if (source[n] === '`') {
        push('template', source.slice(at, n + 1))
        return true
      } else if (source[n] === '$' && source[n + 1] === '{') {
        push('template', source.slice(at, n))
        push('punct', '${')
        opened.push('${')
        return true
      }
    }
    return false
  }
  while (at < source.length) {
    const space = take(SPACE)
    if (space) {
      at += space.length
      continue
    }
    const char = source[at] as string
    if (char === '`') {
      if (!template(at + 1)) return undefined
      continue
    }
    const text = take(STRING)
    if (text) {
      push('string', text)
      continue
    }
    if (char === "'" || char === '"') return undefined
    const word = take(WORD)
    if (word) {
      push('word', word)
      continue
    }
    const number = take(NUMBER)
    if (number) {
      push('number', number)
      continue
    }
    if (char === '/') {
      const last = out.at(-1)
      const value =
        last === undefined ||
        (last.kind === 'punct' && !/^[)\]}]$/.test(last.text)) ||
        (last.kind === 'word' && BEFORE_VALUE.test(last.text))
      const regex = value ? take(REGEX) : undefined
      if (regex) {
        push('regex', regex)
        continue
      }
    }
    const punct = take(PUNCT) as string
    if (/^[([{]$/.test(punct)) opened.push(punct)
    if (/^[)\]}]$/.test(punct)) {
      const open = opened.pop()
      const closes = { ')': '(', ']': '[', '}': '{' }[punct]
      if (open !== closes && !(open === '${' && punct === '}')) return undefined
      push('punct', punct)
      if (open === '${' && !template(at)) return undefined
      continue
    }
    push('punct', punct)
  }
  return opened.length === 0 ? out : undefined
}

/** The index of the token that closes the bracket at `open`. */
export function closingToken(tokens: readonly CodeToken[], open: number): number {
  let depth = 0
  for (let n = open; n < tokens.length; n++) {
    const { kind, text } = tokens[n] as CodeToken
    if (kind !== 'punct') continue
    if (/^(?:[([{]|\$\{)$/.test(text)) depth++
    else if (/^[)\]}]$/.test(text) && --depth === 0) return n
  }
  return tokens.length - 1
}

/** The index of the last token of what opens at `at`: a bracket's contents, or a call's `<…>`; `at` for neither. */
export function endOfGroup(tokens: readonly CodeToken[], at: number): number {
  const { kind, text, start } = tokens[at] as CodeToken
  if (kind !== 'punct') return at
  if (/^(?:[([{]|\$\{)$/.test(text)) return closingToken(tokens, at)
  const before = tokens[at - 1]
  if (text !== '<' || before?.kind !== 'word' || before.end !== start) return at
  let depth = 0
  for (let n = at; n < tokens.length; n++) {
    const token = tokens[n] as CodeToken
    if (token.kind !== 'punct') continue
    if (token.text === '<') depth++
    else if (token.text === '>' && --depth === 0) return tokens[n + 1]?.text === '(' ? n : at
    else if (/^[([{]$/.test(token.text)) n = closingToken(tokens, n)
    else if (/^(?:[)\]};]|&&|\|\|)$/.test(token.text)) return at
  }
  return at
}

/** What is between the bracket at `open` and its close, split at its commas: token indexes, the end outside. */
export function itemsWithin(tokens: readonly CodeToken[], open: number): Array<[number, number]> {
  const close = closingToken(tokens, open)
  const out: Array<[number, number]> = []
  let from = open + 1
  for (let n = from; n <= close; n++) {
    const { kind, text } = tokens[n] as CodeToken
    const end = n < close ? endOfGroup(tokens, n) : n
    if (end > n) n = end
    else if (n === close || (kind === 'punct' && text === ',')) {
      if (n > from) out.push([from, n])
      from = n + 1
    }
  }
  return out
}
