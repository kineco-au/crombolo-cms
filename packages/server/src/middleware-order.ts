/**
 * Story 770: a middleware's `order` as its file writes it, changed in the text of the module.
 * docs/rendering.md, "Middleware kept with the components".
 */

/** The source, position for position, with comments blank and strings filled, so neither is matched in. */
function codeOnly(source: string): string {
  const token =
    /\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\[\s\S]|[^`\\])*`/g
  return source.replace(token, (text) => text.replace(/[^\n]/g, text.startsWith('/') ? ' ' : '_'))
}

/** Where the bracket opened at `from` closes, or -1. */
function closes(code: string, from: number): number {
  let depth = 0
  for (let at = from; at < code.length; at++) {
    if ('{(['.includes(code[at] as string)) depth++
    else if ('})]'.includes(code[at] as string) && --depth === 0) return at
  }
  return -1
}

/** `code` from inside a bracket with what is nested deeper blanked. */
function shallow(code: string): string {
  let depth = 0
  return [...code]
    .map((char) => {
      if ('{(['.includes(char)) depth++
      const kept = depth === 0 || char === '\n' ? char : '_'
      if ('})]'.includes(char)) depth--
      return kept
    })
    .join('')
}

/**
 * The module's text with this order on the middleware exported by this name, or undefined where
 * its options are not written there or its order is not a plain number.
 */
export function withOrder(source: string, exported: string, order: number): string | undefined {
  const code = codeOnly(source)
  const made = new RegExp(
    `\\bexport\\s+const\\s+${exported.replaceAll('$', '\\$')}\\b[^=]*=\\s*(?:[\\w$]+\\.)?define\\w*Middleware\\s*(?:<[^(]*>)?\\(\\s*(?=\\{)`,
  ).exec(code)
  if (!made) return undefined
  const opens = made.index + made[0].length
  const end = closes(code, opens)
  if (end < 0) return undefined
  const options = shallow(code.slice(opens + 1, end))
  const at = opens + 1
  const written = /(^|[\s,])order(\s*:\s*)([^,]*?)(?=\s*(?:,|$))/.exec(options)
  if (written) {
    const value = written[3] as string
    if (!/^-?\d[\d_]*(\.\d+)?$/.test(value)) return undefined
    const from = at + written.index + `${written[1]}order${written[2]}`.length
    return `${source.slice(0, from)}${order}${source.slice(from + value.length)}`
  }
  // Shorthand, or quoted: written, but not in a way changed here.
  if (/(^|[\s,])order\s*(,|$)/.test(options)) return undefined
  if (/['"]order['"]\s*:/.test(source.slice(at, end))) return undefined
  const last = options.trimEnd()
  if (last === '') return undefined
  const after = at + last.length
  const comma = last.endsWith(',')
  const indent = /\n([ \t]*)\S/.exec(options)?.[1]
  const added =
    indent === undefined
      ? `${comma ? '' : ','} order: ${order}`
      : `${comma ? '' : ','}\n${indent}order: ${order},`
  return `${source.slice(0, after)}${added}${source.slice(after)}`
}
