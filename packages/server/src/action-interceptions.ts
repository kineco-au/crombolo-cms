/**
 * Story 728: what each action has intercepted off the live site, read from its code: whether
 * it is wrapped in `interceptable`, and each operation it reaches, through its own module's
 * functions and its imports under `components/`, that is, or an entry it stores, an e-mail it
 * sends or a post to an address, intercepted with nothing to wrap (stories 742, 743 and 746).
 * Nothing is run.
 * docs/writing-components.md, "Server actions in the back office".
 */
import { posix } from 'node:path'
import type { EntryDecision } from '@crombolo/render'

/** One operation wrapped in `interceptable` that an action reaches. */
export interface InterceptedInCode {
  /** What it does, in the code's words; null where they are not a plain string. */
  does: string | null
  /** The file it is wrapped in, by its path under `components/`. */
  path: string
}

/** What an action has intercepted, as its code says. */
export interface ActionInterception {
  /** Wrapped whole, so what it writes through `site()` is intercepted. */
  whole: boolean
  operations: InterceptedInCode[]
  /** Whose rule says where: `own` where the action or an operation gives `interceptIn`; null for nothing intercepted. */
  rule: 'default' | 'own' | null
  /** The file holding its own rule, by its path under `components/`. */
  rulePath?: string
}

type Kind = 'name' | 'string' | 'template' | 'other' | 'punct'
interface Token {
  kind: Kind
  /** A name or punctuation as written; a plain string's value. */
  text: string
}

const NAME = /[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*/uy
const NUMBER = /\.?\d[\w.]*/y
const PUNCT = /=>|\?\.(?!\d)|\.\.\.|[^\s]/y
/** What a `/` after it starts a pattern rather than divides. */
const BEFORE_PATTERN = new Set(
  'return typeof case in of delete void throw new instanceof do else await yield'.split(' '),
)

/** A string literal's value. */
function stringValue(literal: string): string {
  return literal
    .slice(1, -1)
    .replace(/\\(u\{[\da-f]+\}|u[\da-f]{4}|x[\da-f]{2}|\r?\n|[\s\S])/gi, (_, escaped: string) => {
      const hex = /^(?:u\{([\da-f]+)\}|[ux]([\da-f]+))$/i.exec(escaped)
      if (hex) return String.fromCodePoint(Number.parseInt((hex[1] ?? hex[2]) as string, 16))
      if (/^\r?\n$/.test(escaped)) return ''
      return { n: '\n', t: '\t', r: '\r' }[escaped] ?? escaped
    })
}

/** JavaScript as tokens; what a template holds in `${}` follows it, in parentheses. */
function tokensOf(code: string): Token[] {
  const out: Token[] = []
  let at = 0
  const sticky = (pattern: RegExp) => {
    pattern.lastIndex = at
    return pattern.exec(code)?.[0]
  }
  const template = () => {
    const from = at++
    const held: Token[] = []
    while (at < code.length && code[at] !== '`') {
      if (code[at] === '\\') at += 2
      else if (code[at] === '$' && code[at + 1] === '{') {
        at += 2
        held.push({ kind: 'punct', text: '(' })
        read(held, true)
        held.push({ kind: 'punct', text: ')' })
      } else at++
    }
    at++
    return { literal: code.slice(from, at), held }
  }
  function read(into: Token[], inTemplate = false): void {
    let depth = 0
    while (at < code.length) {
      const char = code[at] as string
      if (/\s/.test(char)) at++
      else if (char === '/' && code[at + 1] === '/') {
        const end = code.indexOf('\n', at)
        at = end < 0 ? code.length : end
      } else if (char === '/' && code[at + 1] === '*') {
        const end = code.indexOf('*/', at + 2)
        at = end < 0 ? code.length : end + 2
      } else if (char === '"' || char === "'") {
        const from = at++
        while (at < code.length && code[at] !== char) at += code[at] === '\\' ? 2 : 1
        at++
        into.push({ kind: 'string', text: stringValue(code.slice(from, at)) })
      } else if (char === '`') {
        const { literal, held } = template()
        if (held.length === 0) into.push({ kind: 'string', text: stringValue(literal) })
        else into.push({ kind: 'template', text: '' }, ...held)
      } else if (char === '/' && startsPattern(into.at(-1))) {
        let inClass = false
        for (at++; at < code.length && (inClass || code[at] !== '/'); at++) {
          if (code[at] === '\\') at++
          else if (code[at] === '[') inClass = true
          else if (code[at] === ']') inClass = false
        }
        at++
        at += sticky(NAME)?.length ?? 0
        into.push({ kind: 'other', text: '/' })
      } else {
        const name = sticky(NAME)
        const number = name ? undefined : sticky(NUMBER)
        const text = (name ?? number ?? sticky(PUNCT)) as string
        if (inTemplate && text === '{') depth++
        if (inTemplate && text === '}' && depth-- === 0) {
          at++
          return
        }
        at += text.length
        into.push({ kind: name ? 'name' : number ? 'other' : 'punct', text })
      }
    }
  }
  read(out)
  return out
}

const startsPattern = (before: Token | undefined) =>
  !before ||
  (before.kind === 'punct' && ![')', ']', '}'].includes(before.text)) ||
  (before.kind === 'name' && BEFORE_PATTERN.has(before.text))

const OPENS = new Set(['(', '[', '{'])
const CLOSES = new Set([')', ']', '}'])
const is = (token: Token | undefined, text: string) =>
  token !== undefined && token.kind !== 'string' && token.text === text

/** Where the bracket opened at `at` closes. */
function closing(tokens: readonly Token[], at: number): number {
  let depth = 0
  for (let n = at; n < tokens.length; n++) {
    const token = tokens[n] as Token
    if (token.kind !== 'punct') continue
    if (OPENS.has(token.text)) depth++
    else if (CLOSES.has(token.text) && --depth === 0) return n
  }
  return tokens.length
}

/** Tokens split at each comma outside any bracket. */
function split(tokens: readonly Token[]): Token[][] {
  const out: Token[][] = [[]]
  for (let n = 0; n < tokens.length; n++) {
    const token = tokens[n] as Token
    if (is(token, ',')) out.push([])
    else if (token.kind === 'punct' && OPENS.has(token.text)) {
      const end = closing(tokens, n)
      out.at(-1)?.push(...tokens.slice(n, end + 1))
      n = end
    } else out.at(-1)?.push(token)
  }
  return out.filter((part) => part.length > 0)
}

/** A name another module gives: `name` there, or `*` for all of it. */
interface From {
  spec: string
  name: string
}

interface ModuleCode {
  imports: Map<string, From>
  /** Each top-level name, with the code it is. */
  declared: Map<string, Token[]>
  /** Each export, by the name here or the module it comes from. */
  exports: Map<string, { local: string } | From>
  everything: string[]
}

const DECLARES = new Set(['const', 'let', 'var'])
const BLOCKS = new Set('if for while do try switch else catch finally'.split(' '))

/** `{ a, b as c }` as pairs: the name outside, and the one it is given. */
const named = (tokens: readonly Token[]): Array<[string, string]> =>
  split(tokens).map((part) => {
    const as = part.findIndex((token) => is(token, 'as'))
    const first = (part[0] as Token).text
    return as > 0 ? [first, (part.at(-1) as Token).text] : [first, first]
  })

function moduleOf(source: string, path: string): ModuleCode {
  const module: ModuleCode = {
    imports: new Map(),
    declared: new Map(),
    exports: new Map(),
    everything: [],
  }
  let tokens: Token[]
  try {
    const loader = /\.ts$/.test(path) ? 'ts' : 'tsx'
    tokens = tokensOf(
      new Bun.Transpiler({ loader, deadCodeElimination: false }).transformSync(source),
    )
  } catch {
    return module
  }
  let at = 0
  /** The statement from here, and past it: to its `;`, or its block's end. */
  const statement = (list = false): Token[] => {
    const from = at
    const word = tokens[tokens[at]?.text === 'async' ? at + 1 : at]
    const block =
      !list && (['function', 'class', '{'].some((t) => is(word, t)) || BLOCKS.has(word?.text ?? ''))
    while (at < tokens.length && !is(tokens[at], ';')) {
      const token = tokens[at] as Token
      if (token.kind === 'punct' && OPENS.has(token.text)) {
        at = closing(tokens, at)
        if (block && is(token, '{')) break
      }
      at++
    }
    at++
    return tokens.slice(from, at)
  }
  const declare = (code: Token[]): string[] => {
    if (!DECLARES.has(code[0]?.text ?? '')) {
      const name = code.find(
        (token, n) =>
          n > 0 && token.kind === 'name' && !['function', 'extends'].includes(token.text),
      )?.text
      if (!name) return []
      module.declared.set(name, code)
      return [name]
    }
    return split(code.slice(1).filter((token) => !is(token, ';'))).flatMap((part) => {
      const names =
        is(part[0], '{') || is(part[0], '[')
          ? part.slice(0, closing(part, 0)).flatMap((t) => (t.kind === 'name' ? [t.text] : []))
          : [(part[0] as Token).text]
      const equals = part.findIndex((token) => is(token, '='))
      for (const name of names) module.declared.set(name, equals < 0 ? [] : part.slice(equals + 1))
      return names
    })
  }
  while (at < tokens.length) {
    const next = tokens[at + 1]
    if (is(tokens[at], 'import') && !is(next, '(') && !is(next, '.')) {
      const code = statement()
      const from = code.findIndex((token, n) => is(token, 'from') && code[n + 1]?.kind === 'string')
      if (from < 0) continue
      const spec = (code[from + 1] as Token).text
      for (const part of split(code.slice(1, from))) {
        if (is(part[0], '{'))
          for (const [name, local] of named(part.slice(1, -1)))
            module.imports.set(local, { spec, name })
        else if (is(part[0], '*'))
          module.imports.set((part.at(-1) as Token).text, { spec, name: '*' })
        else module.imports.set((part[0] as Token).text, { spec, name: 'default' })
      }
    } else if (is(tokens[at], 'export')) {
      at++
      const starts = tokens[at]
      if (is(starts, '*') || is(starts, '{')) {
        const code = statement(true)
        const from = code.findIndex(
          (token, n) => n > 0 && is(token, 'from') && code[n + 1]?.kind === 'string',
        )
        const spec = from < 0 ? undefined : (code[from + 1] as Token).text
        if (is(starts, '{'))
          for (const [name, given] of named(code.slice(1, closing(code, 0))))
            module.exports.set(given, spec === undefined ? { local: name } : { spec, name })
        else if (spec !== undefined && is(code[1], 'as'))
          module.exports.set((code[2] as Token).text, { spec, name: '*' })
        else if (spec !== undefined) module.everything.push(spec)
      } else if (is(starts, 'default')) {
        at++
        module.declared.set('default', statement())
        module.exports.set('default', { local: 'default' })
      } else for (const name of declare(statement())) module.exports.set(name, { local: name })
    } else declare(statement())
  }
  return module
}

const EXTENSIONS = ['', '.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.tsx', '/index.js']

/** Code that is only a name at the module's top is what the name was given. */
const namedHere = (code: readonly Token[], module: ModuleCode): readonly Token[] =>
  (code.length === 1 && code[0]?.kind === 'name' && module.declared.get(code[0].text)) || code

const givesRule = (options: readonly Token[] | undefined, module: ModuleCode): boolean =>
  options !== undefined &&
  namedHere(options, module).some((token) => token.kind === 'name' && token.text === 'interceptIn')

/** Whether a name in a module is Crombolo's `name`; `*` for all of its package. */
const crombolos = (from: From | undefined, name: string) =>
  from?.spec.startsWith('@crombolo/') && from.name === name

/** `files`, by path under `components/`, as the modules they are, each read once, when first asked. */
function modulesAmong(files: ReadonlyMap<string, string>) {
  const modules = new Map<string, ModuleCode>()
  const moduleAt = (path: string): ModuleCode | undefined => {
    const source = files.get(path)
    if (source === undefined) return undefined
    const module = modules.get(path) ?? moduleOf(source, path)
    modules.set(path, module)
    return module
  }
  const fileOf = (from: string, spec: string): string | undefined => {
    if (!spec.startsWith('.')) return undefined
    const target = posix.normalize(posix.join(posix.dirname(from), spec))
    const bare = target.replace(/\.jsx?$/, '')
    return [...EXTENSIONS.map((end) => `${target}${end}`), `${bare}.ts`, `${bare}.tsx`].find(
      (path) => files.has(path),
    )
  }
  return { moduleAt, fileOf }
}

/**
 * Reads what actions have intercepted from `files`, by path under `components/` with their
 * text. Each module is read once, when an action first reaches it.
 */
export function interceptionReader(files: ReadonlyMap<string, string>) {
  const { moduleAt, fileOf } = modulesAmong(files)

  /** Where what a module exports by a name is written, wherever it is from. */
  const located = (
    at: string | undefined,
    exported: string,
    through = new Set<string>(),
  ): { at: string; local: string } | undefined => {
    const module = at === undefined ? undefined : moduleAt(at)
    if (!module || at === undefined || through.has(at)) return undefined
    through.add(at)
    const out = module.exports.get(exported)
    if (out && 'local' in out) {
      const from = module.declared.has(out.local) ? undefined : module.imports.get(out.local)
      return from ? located(fileOf(at, from.spec), from.name, through) : { at, local: out.local }
    }
    if (out) return located(fileOf(at, out.spec), out.name, through)
    if (exported === 'default') return undefined
    for (const spec of module.everything) {
      const found = located(fileOf(at, spec), exported, through)
      if (found) return found
    }
    return undefined
  }

  const interceptedIn = (path: string, name: string): ActionInterception => {
    const found: ActionInterception = { whole: false, operations: [], rule: null }
    const seen = new Set<string>()
    /** Whether it is made by `formAction`, so that its `accept` is an entry's. */
    let takesEntry = false
    const own = (where: string) => {
      if (found.rule === 'own') return
      found.rule = 'own'
      found.rulePath = where
    }

    const wrapped = (args: readonly Token[], module: ModuleCode, at: string) => {
      const [first, second, third] = split(args)
      if (!first) return
      const does = first.length === 1 && first[0]?.kind === 'string' ? first[0].text : null
      // An action is given alone or with its options; an operation always with what runs it.
      const options = second && namedHere(second, module)
      if (does === null && (isFunction(first) || !options || is(options[0], '{'))) {
        found.whole = true
        found.rule ??= 'default'
        if (givesRule(second, module)) own(at)
        walk(first, module, at)
        return
      }
      if (!found.operations.some((op) => does !== null && op.does === does && op.path === at))
        found.operations.push({ does, path: at })
      found.rule ??= 'default'
      if (givesRule(third, module)) own(at)
      // What it runs is not reached where it is intercepted, but what stands in for it is.
      if (third) walk(third, module, at)
    }

    /** Everything a stretch of code names, followed. */
    const walk = (code: readonly Token[], module: ModuleCode, at: string) => {
      for (let n = 0; n < code.length; n++) {
        const token = code[n] as Token
        if (token.kind !== 'name') continue
        const [before, after] = [code[n - 1], code[n + 1]]
        const ofObject = is(before, '.') || is(before, '?.')
        // Stories 742, 743 and 746: what is Crombolo's own to intercept, wrapped or not.
        const does = !is(after, '(')
          ? undefined
          : token.text === 'accept' && takesEntry && !module.declared.has('accept')
            ? STORES_WORDS
            : ofObject
              ? ofService(code, n, module)
              : undefined
        if (does) {
          if (!found.operations.some((op) => op.does === does && op.path === at))
            found.operations.push({ does, path: at })
          found.rule ??= 'default'
        }
        if (ofObject) continue
        if (is(after, ':') && (is(before, '{') || is(before, ','))) continue
        const from = module.declared.has(token.text) ? undefined : module.imports.get(token.text)
        if (crombolos(from, 'formAction')) takesEntry = true
        let call = crombolos(from, 'interceptable') ? n + 1 : undefined
        const member = is(after, '.') && code[n + 2]?.kind === 'name' ? code[n + 2] : undefined
        if (crombolos(from, '*') && member?.text === 'formAction') takesEntry = true
        if (crombolos(from, '*') && member?.text === 'interceptable') call = n + 3
        if (call !== undefined && is(code[call], '(')) {
          const end = closing(code, call)
          wrapped(code.slice(call + 1, end), module, at)
          n = end
        } else if (from?.name === '*') {
          if (member) follow(fileOf(at, from.spec), member.text)
        } else if (from) follow(fileOf(at, from.spec), from.name)
        else if (module.declared.has(token.text)) enter(at, token.text)
      }
    }

    /** A module's own top-level name. */
    const enter = (at: string, local: string) => {
      const key = `${at}\n${local}`
      const module = moduleAt(at)
      if (!module || seen.has(key)) return
      seen.add(key)
      walk(module.declared.get(local) ?? [], module, at)
    }

    const follow = (at: string | undefined, exported: string) => {
      const to = located(at, exported)
      if (to) enter(to.at, to.local)
    }

    follow(path, name)
    return found
  }

  /** Which decision an export runs on, made by `onApproved` or `onRejected` (story 745). */
  const decides = (path: string, name: string): EntryDecision | undefined => {
    const to = located(path, name)
    const module = to && moduleAt(to.at)
    let code: readonly Token[] = module?.declared.get(to?.local ?? '') ?? []
    while (module) {
      const from = module.imports.get(code[0]?.text ?? '')
      if (!from?.spec.startsWith('@crombolo/')) return undefined
      const all = from.name === '*' && is(code[1], '.')
      const called = all ? code[2]?.text : from.name
      const open = all ? 3 : 1
      if (!is(code[open], '(')) return undefined
      if (called === 'onApproved') return 'approved'
      if (called === 'onRejected') return 'rejected'
      if (called !== 'interceptable') return undefined
      code = code.slice(open + 1)
    }
    return undefined
  }
  return { interceptedIn, decides }
}

/** What an action made by `formAction` is written for: a type by its alias, or null for any form's. */
export interface FormActionInCode {
  type: string | null
}

/**
 * Story 747: whether an export of a module is an action made by `formAction`, wrapped in
 * `interceptable` or not, and the type it is written for. Nothing is run.
 */
export function formActionReader(files: ReadonlyMap<string, string>) {
  const { moduleAt, fileOf } = modulesAmong(files)

  /** What a name of a module is, wherever it is from. */
  const named = (at: string, name: string, through: Set<string>): FormActionInCode | undefined => {
    const module = moduleAt(at)
    if (!module || through.has(`${at}\n${name}`)) return undefined
    through.add(`${at}\n${name}`)
    const code = module.declared.get(name)
    if (code) return made(code, module, at, through)
    const from = module.imports.get(name)
    return from && exported(fileOf(at, from.spec), from.name, through)
  }
  const exported = (
    at: string | undefined,
    name: string,
    through: Set<string>,
  ): FormActionInCode | undefined => {
    const module = at === undefined ? undefined : moduleAt(at)
    if (!module || at === undefined) return undefined
    const out = module.exports.get(name)
    if (out)
      return 'local' in out
        ? named(at, out.local, through)
        : exported(fileOf(at, out.spec), out.name, through)
    for (const spec of module.everything) {
      const found = exported(fileOf(at, spec), name, through)
      if (found) return found
    }
    return undefined
  }
  const made = (
    written: readonly Token[],
    module: ModuleCode,
    at: string,
    through: Set<string>,
  ): FormActionInCode | undefined => {
    const code = written.filter((token, n) => !(is(token, ';') && n === written.length - 1))
    const [first, second, third] = code
    if (first?.kind !== 'name') return undefined
    if (code.length === 1) return named(at, first.text, through)
    const from = module.imports.get(first.text)
    const whole = crombolos(from, '*') && is(second, '.')
    const called = whole ? third?.text : from?.spec.startsWith('@crombolo/') ? from.name : undefined
    const opens = whole ? 3 : 1
    if (!is(code[opens], '(')) return undefined
    const args = split(code.slice(opens + 1, closing(code, opens)))
    if (called === 'interceptable') return args[0] && made(args[0], module, at, through)
    if (called !== 'formAction') return undefined
    if (args.length < 2) return { type: null }
    const type = args[0]?.length === 1 ? module.imports.get(args[0][0]?.text ?? '') : undefined
    return { type: type?.name ?? '' }
  }

  return (path: string, name: string): FormActionInCode | undefined =>
    exported(path, name, new Set())
}

/** Whether code is a function written out: `async (form) => …`, `function …`. */
function isFunction(code: readonly Token[]): boolean {
  const at = is(code[0], 'async') ? 1 : 0
  if (is(code[at], 'function')) return true
  if (is(code[at], '(')) return is(code[closing(code, at) + 1], '=>')
  return code[at]?.kind === 'name' && is(code[at + 1], '=>')
}

/** An entry an action stores, which form's it is said only as it runs. */
export const STORES_WORDS = 'Store an entry'
/** What of `site()` is intercepted with nothing to wrap, by its service and its call. */
const SERVICE_WORDS: Readonly<Record<string, string>> = {
  'entries.store': STORES_WORDS,
  'email.send': 'Send an email',
  'http.post': 'Post to an address',
}

/** What the call at `n` does where it is one of `site()`'s, and not of something the module has by the name. */
function ofService(code: readonly Token[], n: number, module: ModuleCode): string | undefined {
  const service = code[n - 2]
  const does = SERVICE_WORDS[`${service?.text}.${code[n]?.text}`]
  if (!service || !does) return undefined
  const beneath = is(code[n - 3], '.') || is(code[n - 3], '?.')
  const called = beneath && is(code[n - 4], ')')
  const root = !beneath ? service : called ? code[n - 6] : code[n - 4]
  if (is(root, 'site')) return does
  const own = root && (module.imports.has(root.text) || module.declared.has(root.text))
  return called || own ? undefined : does
}
/** What a wrapped action's own writes are called. */
export const WHOLE_WORDS = 'Site and cart'
/** An operation whose description is worked out in code. */
export const UNNAMED_WORDS = 'An operation'
/** Nothing intercepted. */
export const NOTHING_WORDS = 'Nothing'
export const RULE_WORDS = { default: 'Default', own: 'Its own' } as const

/** What an action has intercepted, in words, in order; none for nothing. */
export const interceptedWords = (found: ActionInterception): string[] => [
  ...(found.whole ? [WHOLE_WORDS] : []),
  ...found.operations.map((op) => op.does ?? UNNAMED_WORDS),
]
