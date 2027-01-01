/** The words in a source file: each string and template, `…` where one takes a value. Pure. */

const REGEX_BEFORE = /(?:^|[(,=:[!&|?{};+\n]|=>|\breturn|\btypeof|\bcase)\s*$/

/** A template of markup, whose words are between its tags and in its attributes. */
const MARKUP = /<[a-z/]/i

/** The end of a regular expression that opens at `at`. */
function regexEnd(code: string, at: number): number {
  let inClass = false
  for (let i = at + 1; i < code.length; i++) {
    const c = code[i]
    if (c === '\\') i++
    else if (c === '\n') return at + 1
    else if (c === '[') inClass = true
    else if (c === ']') inClass = false
    else if (c === '/' && !inClass) return i + 1
  }
  return at + 1
}

export function wordsIn(code: string): string[] {
  const found: string[] = []
  /** Reads code from `i`, to the `}` that closes a template's value where it is in one. */
  const read = (from: number, inValue: boolean): number => {
    let depth = 0
    let i = from
    while (i < code.length) {
      const c = code[i] as string
      if (c === '/' && code[i + 1] === '/') {
        const end = code.indexOf('\n', i)
        i = end < 0 ? code.length : end
      } else if (c === '/' && code[i + 1] === '*') {
        const end = code.indexOf('*/', i + 2)
        i = end < 0 ? code.length : end + 2
      } else if (c === '/' && REGEX_BEFORE.test(code.slice(Math.max(0, i - 20), i)))
        i = regexEnd(code, i)
      else if (c === "'" || c === '"') {
        let text = ''
        for (i++; i < code.length && code[i] !== c && code[i] !== '\n'; i++)
          text += code[i] === '\\' ? code[++i] : code[i]
        found.push(text)
        i++
      } else if (c === '`') {
        let text = ''
        i++
        while (i < code.length && code[i] !== '`') {
          if (code[i] === '\\') {
            text += code[i + 1]
            i += 2
          } else if (code[i] === '$' && code[i + 1] === '{') {
            text += '…'
            i = read(i + 2, true)
          } else text += code[i++]
        }
        found.push(...(MARKUP.test(text) ? text.split(/[<>"]/) : [text]))
        i++
      } else {
        if (c === '{') depth++
        if (c === '}' && depth-- === 0 && inValue) return i + 1
        i++
      }
    }
    return i
  }
  read(0, false)
  return found
}
