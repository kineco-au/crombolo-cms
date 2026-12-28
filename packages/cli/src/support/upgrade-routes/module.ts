/** A site's module read without running it (story 768): its statements, what it imports, what it names. */
import { type CodeToken, closingToken, codeTokens, endOfGroup, quotedPath } from '@crombolo/core'

export interface Binding {
  /** What the module it comes from calls it: `default`, or `*` for all of it. */
  name: string
  as: string
  typeOnly: boolean
}

export interface Statement {
  kind: 'import' | 'reexport' | 'variable' | 'declaration' | 'type' | 'default' | 'other'
  /** Token indexes, the end outside. */
  from: number
  to: number
  /** What it names in the module. */
  names: string[]
  exported: boolean
  /** Its one variable's value, or a default export's. */
  value?: [number, number]
  bindings: Binding[]
  /** The token that names the module it imports. */
  specifier?: number
  typeOnly: boolean
}

export interface SiteModule {
  source: string
  tokens: CodeToken[]
  statements: Statement[]
}

/** A token at the end of a line after which a statement goes on. */
const GOES_ON =
  /^(?:=>|\.\.\.|\?\.|[-+*/%&|^=<>?:,.([{!~]|[=!]==?|[<>]=|&&=?|\|\|=?|\?\?=?|[-+*/%&|^]=|import|from|export|default|extends|implements|as|satisfies|return|typeof|keyof|const|let|var|function|class|new|await|async|in|of|instanceof|type|interface|enum|declare|abstract|else)$/
/** A token at the start of a line that carries on the statement above it. */
const CARRIES_ON =
  /^(?:=>|\?\.|[-+*/%&|^=<>?:,.()[\]{}]|[=!]==?|[<>]=|&&=?|\|\|=?|\?\?=?|[-+*/%&|^]=|as|satisfies|extends|implements|from|in|of|instanceof|else|catch|finally|with)$/

const STARTS =
  /^(?:import|export|const|let|var|function|class|type|interface|enum|async|declare|abstract)$/

function statementRanges(source: string, tokens: readonly CodeToken[]): Array<[number, number]> {
  const out: Array<[number, number]> = []
  let from = 0
  for (let n = 0; n < tokens.length; n++) {
    const token = tokens[n] as CodeToken
    if (token.kind === 'punct' && /^(?:[([{]|\$\{)$/.test(token.text)) n = closingToken(tokens, n)
    const last = tokens[n] as CodeToken
    const next = tokens[n + 1]
    const ends =
      !next ||
      (last.kind === 'punct' && last.text === ';') ||
      (source.slice(last.end, next.start).includes('\n') &&
        !(
          last.kind !== 'string' &&
          GOES_ON.test(last.text) &&
          !(/^[>!]$/.test(last.text) && STARTS.test(next.text))
        ) &&
        next.kind !== 'template' &&
        !(next.kind !== 'string' && CARRIES_ON.test(next.text)) &&
        next.text !== ';')
    if (!ends) continue
    out.push([from, n + 1])
    from = n + 1
  }
  return out
}

/** The names in an import's or an export's braces. */
function named(tokens: readonly CodeToken[], open: number, typeOnly: boolean): Binding[] {
  const out: Binding[] = []
  let words: string[] = []
  for (let n = open + 1; n <= closingToken(tokens, open); n++) {
    const { text } = tokens[n] as CodeToken
    if (text !== ',' && text !== '}') {
      words.push(text.replace(/^(['"])(.*)\1$/, '$2'))
      continue
    }
    const typed = words[0] === 'type' && words.length > 1 && words[1] !== 'as'
    const [name, , as] = typed ? words.slice(1) : words
    if (name) out.push({ name, as: as ?? name, typeOnly: typeOnly || typed })
    words = []
  }
  return out
}

/** The names a `const` declares, and the value of one that declares one plain name. */
function variables(tokens: readonly CodeToken[], from: number, to: number) {
  const names: string[] = []
  let value: [number, number] | undefined
  let reading: 'name' | 'type' | 'value' = 'name'
  let plain = true
  let angles = 0
  for (let n = from; n < to; n++) {
    const { kind, text } = tokens[n] as CodeToken
    if (reading === 'name' && kind === 'punct' && /^[[{]$/.test(text)) {
      plain = false
      const close = closingToken(tokens, n)
      for (const inner of tokens.slice(n, close)) if (inner.kind === 'word') names.push(inner.text)
      n = close
    } else if (reading === 'name' && kind === 'word') names.push(text)
    else if (reading === 'name' && text === ':') reading = 'type'
    else if (reading === 'type' && /^[<>]$/.test(text)) angles += text === '<' ? 1 : -1
    else if (reading !== 'value' && text === '=') {
      reading = 'value'
      value = [n + 1, to]
    } else if (text === ',' && kind === 'punct' && (reading !== 'type' || angles === 0)) {
      reading = 'name'
      plain = false
    } else n = endOfGroup(tokens, n)
  }
  return { names, ...(plain && value ? { value } : {}) }
}

function statementAt(tokens: readonly CodeToken[], from: number, to: number): Statement {
  const text = (n: number) => (n < to ? (tokens[n]?.text ?? '') : '')
  const base = { from, to, names: [], exported: false, bindings: [], typeOnly: false }
  const last = text(to - 1) === ';' ? to - 1 : to
  const moduleNamed = () => {
    for (let n = from; n < to; n++)
      if (tokens[n]?.kind === 'string' && text(n - 1) === 'from') return n
    return undefined
  }
  if (text(from) === 'import' && !/^[(.]$/.test(text(from + 1))) {
    let n = from + 1
    if (tokens[n]?.kind === 'string') return { ...base, kind: 'import', specifier: n }
    const typeOnly = text(n) === 'type' && !/^(?:from|,)$/.test(text(n + 1))
    if (typeOnly) n++
    const bindings: Binding[] = []
    for (; n < to && text(n) !== 'from'; n++) {
      if (text(n) === '{') {
        bindings.push(...named(tokens, n, typeOnly))
        n = closingToken(tokens, n)
      } else if (text(n) === '*') {
        bindings.push({ name: '*', as: text(n + 2), typeOnly })
        n += 2
      } else if (text(n) !== ',') bindings.push({ name: 'default', as: text(n), typeOnly })
    }
    return {
      ...base,
      kind: 'import',
      bindings,
      typeOnly: typeOnly || (bindings.length > 0 && bindings.every((one) => one.typeOnly)),
      names: bindings.map(({ as }) => as),
      specifier: moduleNamed(),
    }
  }
  const exported = text(from) === 'export'
  let at = exported ? from + 1 : from
  if (exported && text(at) === 'default')
    return { ...base, kind: 'default', exported, value: [at + 1, last] }
  const typed = text(at) === 'type' && /^[{*]$/.test(text(at + 1))
  if (exported && /^[{*]$/.test(text(typed ? at + 1 : at))) {
    const open = typed ? at + 1 : at
    const star = text(open) === '*'
    return {
      ...base,
      kind: 'reexport',
      exported,
      typeOnly: typed,
      bindings: star
        ? [{ name: '*', as: text(open + 1) === 'as' ? text(open + 2) : '*', typeOnly: typed }]
        : named(tokens, open, typed),
      specifier: moduleNamed(),
    }
  }
  while (/^(?:declare|abstract|async)$/.test(text(at))) at++
  const word = text(at)
  if (/^(?:type|interface|namespace)$/.test(word) && tokens[at + 1]?.kind === 'word')
    return {
      ...base,
      kind: word === 'namespace' ? 'declaration' : 'type',
      exported,
      names: [text(at + 1)],
    }
  if (/^(?:function|class|enum)$/.test(word) || (word === 'const' && text(at + 1) === 'enum')) {
    const name = tokens.slice(at + 1, to).find(({ text: one }) => !/^(?:\*|enum)$/.test(one))
    return { ...base, kind: 'declaration', exported, names: name ? [name.text] : [] }
  }
  if (/^(?:const|let|var)$/.test(word)) {
    const { names, value } = variables(tokens, at + 1, last)
    return { ...base, kind: 'variable', exported, names, ...(value ? { value } : {}) }
  }
  return { ...base, kind: 'other', exported }
}

/** A module's statements, or undefined where it cannot be read. */
export function readModule(source: string): SiteModule | undefined {
  const tokens = codeTokens(source)
  if (!tokens) return undefined
  return {
    source,
    tokens,
    statements: statementRanges(source, tokens).map(([from, to]) => statementAt(tokens, from, to)),
  }
}

export interface ModuleImport {
  /** The token that names the module. */
  token: number
  specifier: string
  typeOnly: boolean
}

/** Every module a file names: its imports, what it exports of another, and each `import('…')`. */
export function importsOf({ tokens, statements }: SiteModule): ModuleImport[] {
  const typed = new Map(statements.map(({ specifier, typeOnly }) => [specifier, typeOnly]))
  return tokens.flatMap(({ kind, text }, n) => {
    if (kind !== 'string') return []
    const called = tokens[n - 1]?.text === '(' && tokens[n - 2]?.text === 'import'
    if (!typed.has(n) && !called) return []
    return [
      {
        token: n,
        specifier: text.slice(1, -1),
        typeOnly: called ? tokens[n - 3]?.text === 'typeof' : typed.get(n) === true,
      },
    ]
  })
}

/** Which of these names the tokens use: not one after a dot, nor a property's own name. */
export function namesUsed(
  { tokens }: SiteModule,
  from: number,
  to: number,
  names: ReadonlySet<string>,
): Set<string> {
  const out = new Set<string>()
  const opened: string[] = []
  for (let n = 0; n < to; n++) {
    const { kind, text } = tokens[n] as CodeToken
    if (kind === 'punct') {
      if (/^(?:[([{]|\$\{)$/.test(text)) opened.push(text)
      else if (/^[)\]}]$/.test(text)) opened.pop()
      continue
    }
    if (n < from || kind !== 'word' || !names.has(text)) continue
    const before = tokens[n - 1]?.text ?? ''
    if (n > 0 && /^\??\.$/.test(before)) continue
    if (opened.at(-1) === '{' && /^[{,]$/.test(before) && tokens[n + 1]?.text === ':') continue
    out.add(text)
  }
  return out
}

/** Why a file does not do the same from another folder, by what it reads of its own place. */
export function readsItsPlace({ tokens }: SiteModule): string | undefined {
  for (const [n, { kind, text }] of tokens.entries()) {
    if (kind !== 'word') continue
    if (/^__(?:dirname|filename)$/.test(text)) return text
    if (text === 'require' && tokens[n + 1]?.text === '(') return 'require()'
    if (text !== 'meta' || tokens[n - 1]?.text !== '.' || tokens[n - 2]?.text !== 'import') continue
    const member = tokens[n + 2]?.text ?? ''
    if (tokens[n + 1]?.text !== '.' || !/^(?:env|main|hot)$/.test(member))
      return `import.meta${tokens[n + 1]?.text === '.' ? `.${member}` : ''}`
  }
  return undefined
}

/** A module's text with `edits` made: offsets in it, and what goes there. */
export function edited(
  source: string,
  edits: ReadonlyArray<{ start: number; end: number; text: string }>,
): string {
  let out = source
  for (const { start, end, text } of [...edits].sort((a, b) => b.start - a.start || b.end - a.end))
    out = out.slice(0, start) + text + out.slice(end)
  return out
}

/** The lines a statement or an item is on, for it to be taken out with no gap left. */
export function wholeLines(source: string, start: number, end: number): [number, number] {
  let from = start
  while (from > 0 && /[ \t]/.test(source[from - 1] as string)) from--
  let to = end
  while (/[ \t;]/.test(source[to] ?? '')) to++
  if ((from > 0 && source[from - 1] !== '\n') || (source[to] ?? '\n') !== '\n') return [start, end]
  to = Math.min(to + 1, source.length)
  // The blank line under it goes too where there is one above, or nothing.
  if (from === 0 || /\n[ \t]*\n$/.test(source.slice(0, from)))
    while (/^[ \t]*\n/.test(source.slice(to))) to = source.indexOf('\n', to) + 1
  return [from, to]
}

/** Where the comment directly above an offset starts, or the offset itself. */
export function withComment(source: string, start: number): number {
  const line = source.lastIndexOf('\n', start - 1) + 1
  if (source.slice(line, start).trim() !== '') return start
  const above = /(?:^[ \t]*\/\/[^\n]*\n|^[ \t]*\/\*(?:(?!\*\/)[\s\S])*\*\/[ \t]*\n)+$/m.exec(
    source.slice(0, line),
  )
  if (!above) return start
  return above.index + (/^[ \t]*/.exec(above[0])?.[0].length ?? 0)
}

/** An import with only the bindings `keep` says, or an empty text where none is left. */
export function importKeeping(
  module: SiteModule,
  statement: Statement,
  keep: (binding: Binding) => boolean,
  specifier?: string,
): string {
  const { source, tokens } = module
  const at = tokens[statement.specifier as number] as CodeToken
  const last = tokens[statement.to - 1] as CodeToken
  const kept = statement.bindings.filter(keep)
  if (kept.length === 0) return ''
  const wholly = tokens[statement.from + 1]?.text === 'type' && statement.typeOnly
  const plain = kept.filter(({ name }) => name === 'default').map(({ as }) => as)
  const all = kept.filter(({ name }) => name === '*').map(({ as }) => `* as ${as}`)
  const each = kept
    .filter(({ name }) => name !== 'default' && name !== '*')
    .map(
      ({ name, as, typeOnly }) =>
        `${typeOnly && !wholly ? 'type ' : ''}${name}${as === name ? '' : ` as ${as}`}`,
    )
  const tail = `${specifier === undefined ? at.text : quotedPath(specifier, "'")}${source.slice(at.end, last.end)}`
  const head = `import ${wholly ? 'type ' : ''}`
  const line = `${head}${[...plain, ...all, ...(each.length > 0 ? [`{ ${each.join(', ')} }`] : [])].join(', ')} from ${tail}`
  return line.length <= 100 || each.length === 0
    ? line
    : `${head}${[...plain, ...all, `{\n${each.map((one) => `  ${one},\n`).join('')}}`].join(', ')} from ${tail}`
}
