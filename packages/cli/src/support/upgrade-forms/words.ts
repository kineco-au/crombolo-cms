/** A form's words as its markup writes them, each `{#key}` a call of `dictionary` (story 751). */
import { definitionWriting } from '@crombolo/schema'

const { quoted } = definitionWriting

export { quoted }

const WORD = /\{#([^{}\s]+)\}/g

/** Writes words into markup, and remembers whether any came from the dictionary. */
export class Words {
  /** Whether what was written calls `dictionary`. */
  used = false

  /** `isItem` says whether a key names one of the site's items: one that does not shows as written. */
  constructor(private readonly isItem: (key: string) => boolean) {}

  /** The text as code: a string, a call, or a template of both. */
  code(text: string): string {
    const parts: Array<{ text: string } | { key: string }> = []
    let at = 0
    for (const match of text.matchAll(WORD)) {
      const key = match[1] as string
      if (!this.isItem(key)) continue
      if (match.index > at) parts.push({ text: text.slice(at, match.index) })
      parts.push({ key })
      at = match.index + match[0].length
    }
    if (parts.length === 0) return quoted(text)
    this.used = true
    if (at < text.length) parts.push({ text: text.slice(at) })
    const [only] = parts
    if (parts.length === 1 && only && 'key' in only) return `dictionary(${quoted(only.key)})`
    return template(
      parts.map((part) => ('key' in part ? { code: `dictionary(${quoted(part.key)})` } : part)),
    )
  }

  /** The text as an element's children. */
  child(text: string): string {
    const code = this.code(text)
    const plain = code === quoted(text) && !/[{}<>&]|^\s|\s$|\s\s|\n/.test(text) && text !== ''
    return plain ? text : `{${code}}`
  }

  /** The text as an attribute, ` name="…"`. */
  attribute(name: string, text: string): string {
    const code = this.code(text)
    return code === quoted(text) && !/["&\\\n]/.test(text)
      ? `${name}="${text}"`
      : `${name}={${code}}`
  }
}

/** A template literal of text and code. */
export function template(parts: ReadonlyArray<{ text: string } | { code: string }>): string {
  const body = parts
    .map((part) =>
      'code' in part
        ? `\${${part.code}}`
        : part.text
            .replace(/\\/g, '\\\\')
            .replace(/`/g, '\\`')
            .replace(/\$\{/g, '\\${')
            .replace(/\n/g, '\\n'),
    )
    .join('')
  return `\`${body}\``
}
