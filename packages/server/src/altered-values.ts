/**
 * What a template's code says a click in the preview cannot find (story 582): a field's value it
 * changes, or puts other words round, as it writes it. Read from the source, so what a variable or
 * a function of the site's own does to a value is not seen.
 */

/** A field whose words are written altered. */
export interface AlteredValue {
  line: number
  field: string
}

const COMMENT = /\/\*[\s\S]*?\*\/|(?<![:\w"'`])\/\/[^\n]*/g
const READ = /\.(?:text|value)\(\s*(["'`])([\w-]+)\1/g
const ALTERS =
  /^\s*\??\.(?:toUpperCase|toLowerCase|toLocaleUpperCase|toLocaleLowerCase|slice|substring|substr|replace|replaceAll|split|join|concat|padStart|padEnd|repeat|at|charAt|toFixed|toLocaleString)\(/

/** The index just past what closes the bracket opened before `from`. */
function past(source: string, from: number): number {
  let depth = 1
  for (let at = from; at < source.length; at++) {
    const c = source[at] as string
    if (c === '"' || c === "'" || c === '`') {
      for (at++; at < source.length && source[at] !== c; at++) if (source[at] === '\\') at++
    } else if ('([{'.includes(c)) depth += 1
    else if (')]}'.includes(c) && --depth === 0) return at + 1
  }
  return source.length
}

/** Where the `{` round a place is, or -1. */
function opener(source: string, from: number): number {
  let depth = 0
  for (let at = from - 1; at >= 0; at--) {
    if (source[at] === '}') depth += 1
    else if (source[at] === '{' && depth-- === 0) return at
  }
  return -1
}

/** Whether the `{` at a place holds what an element shows, and no attribute, object or function. */
function shows(source: string, at: number, upTo: number): boolean {
  const before = source.slice(0, at).trimEnd()
  return (
    /(?:[^=]>|[}\w.;!"'’”£€–—-])$/.test(before) &&
    !/\b(?:else|try|do|finally)$/.test(before) &&
    !/;|\b(?:const|let|var|return|if|throw)\b/.test(source.slice(at + 1, upTo))
  )
}

/** The fields a file writes altered, each once a line. Pure. */
export function alteredIn(source: string): AlteredValue[] {
  // Blanked rather than removed, so what is left keeps its lines.
  const code = source.replace(COMMENT, (comment) => comment.replace(/[^\n]/g, ' '))
  const found = new Map<string, AlteredValue>()
  for (const match of code.matchAll(READ)) {
    const end = past(code, match.index + match[0].indexOf('(') + 1)
    let after = end
    for (let step = ALTERS.exec(code.slice(after)); step; step = ALTERS.exec(code.slice(after)))
      after = past(code, after + step[0].length)
    const rest = code.slice(after).trimStart()
    let holder = opener(code, match.index)
    const joined = code[holder - 1] === '$'
    if (joined) {
      // Handed to a function, as a dictionary's key is, it is not what is written.
      if (/[\w$]\(\s*$/.test(code.slice(0, code.lastIndexOf('`', holder)))) continue
      holder = opener(code, holder - 1)
    }
    if (holder < 0 || !shows(code, holder, match.index)) continue
    // Tested rather than written: `model.text('a').slice(0, 1) === 'x'`.
    if (/^(?:[=!]=|[<>]|\?(?!\?)|&&|\??\.)/.test(rest)) continue
    const before = code.slice(holder + 1, match.index)
    if (after === end && !joined && !rest.startsWith('+') && !/\+\s*[\w$.?]*$/.test(before))
      continue
    const line = code.slice(0, match.index).split('\n').length
    found.set(`${line} ${match[2]}`, { line, field: match[2] as string })
  }
  return [...found.values()]
}
