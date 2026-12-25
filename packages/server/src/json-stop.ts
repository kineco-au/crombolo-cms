/** Where JSON that does not parse stops being JSON, which `JSON.parse` does not say here. */

const SPACE = /[ \t\n\r]*/y
/** A string up to its closing quote, or to what may not be in one. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: JSON has none in a string
const STRING = /"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*/y
const ATOM = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/y

/** The offset of the first character that cannot follow; undefined for text that is JSON. Pure. */
export function jsonStop(text: string): number | undefined {
  /** What closes each object and list that is open. */
  const open: Array<'}' | ']'> = []
  let wants: 'value' | 'first' | 'key' | 'colon' | 'next' = 'value'
  let at = 0
  const take = (pattern: RegExp): boolean => {
    pattern.lastIndex = at
    const found = pattern.exec(text)
    at += found?.[0].length ?? 0
    return found !== null
  }
  const string = () => take(STRING) && text[at] === '"' && at++ > 0
  for (;;) {
    take(SPACE)
    const next = text[at]
    const close = open.at(-1)
    if (wants === 'next' && !close) return at < text.length ? at : undefined
    if (close && next === close && (wants === 'next' || wants === 'first')) {
      open.pop()
      at++
      wants = 'next'
    } else if (wants === 'next') {
      if (next !== ',') return at
      at++
      wants = close === '}' ? 'key' : 'value'
    } else if (wants === 'colon') {
      if (next !== ':') return at
      at++
      wants = 'value'
    } else if (wants === 'key' || (wants === 'first' && close === '}')) {
      if (!string()) return at
      wants = 'colon'
    } else if (next === '{' || next === '[') {
      open.push(next === '{' ? '}' : ']')
      at++
      wants = 'first'
    } else {
      if (!(next === '"' ? string() : take(ATOM))) return at
      wants = 'next'
    }
  }
}

/** The line and column of where it stops, each from 1, blank lines before the JSON not counted. Pure. */
export function jsonStopAt(text: string): { line: number; column: number } | undefined {
  const stop = jsonStop(text)
  if (stop === undefined) return undefined
  const blank = /^(?:[ \t\r]*\n)*/.exec(text)?.[0].length ?? 0
  const before = text.slice(Math.min(blank, stop), stop).split('\n')
  return { line: before.length, column: (before.at(-1) as string).length + 1 }
}
