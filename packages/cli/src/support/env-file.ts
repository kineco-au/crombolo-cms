/** Settings written into a site's `.env`, every other line kept as it was (story 641). */

const LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/

/** Whether `value` reads back from a `.env` as written: no quoting, expansion or comment. */
export const envSafe = (value: string): boolean =>
  /^[\x21-\x7e]+$/.test(value) && !/["'`$#\\]/.test(value)

/**
 * `text` with each of `values` set: the first line naming one is replaced, any later ones
 * dropped, and one not there added at the end. Answers the names that were already there.
 */
export function withEnvValues(
  text: string,
  values: Readonly<Record<string, string>>,
): { text: string; replaced: string[] } {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text === '' ? [] : text.split(/\r?\n/)
  if (lines.at(-1) === '') lines.pop()
  const replaced: string[] = []
  const out: string[] = []
  for (const line of lines) {
    const name = LINE.exec(line)?.[1]
    if (name === undefined || !(name in values)) {
      out.push(line)
      continue
    }
    if (replaced.includes(name)) continue
    replaced.push(name)
    out.push(`${name}=${values[name]}`)
  }
  for (const [name, value] of Object.entries(values))
    if (!replaced.includes(name)) out.push(`${name}=${value}`)
  return { text: `${out.join(eol)}${eol}`, replaced }
}
