/**
 * Reads a definition file's syntax: imports, and one exported call whose
 * argument is literals, lists, objects and imported names. It reads that form
 * and nothing else, so a file it accepts holds nothing that could run. The
 * file is never imported. See docs/schema-as-code.md, "Definitions in TypeScript".
 */

export interface Span {
  /** Offsets into the file's text; `end` is one past the last character. */
  start: number
  end: number
}

export interface Comment extends Span {
  /** As written, `//` or the block's marks included. */
  text: string
}

interface NodeBase extends Span {
  /** Comments on the lines above the node. */
  leading: Comment[]
  /** A comment after the node, on its last line. */
  trailing?: Comment
}

export interface StringNode extends NodeBase {
  kind: 'string'
  value: string
  /** `` html`…` ``: text taken as HTML, in a content file (story 504). */
  tag?: 'html'
}
export interface NumberNode extends NodeBase {
  kind: 'number'
  value: number
}
export interface BooleanNode extends NodeBase {
  kind: 'boolean'
  value: boolean
}
export interface NullNode extends NodeBase {
  kind: 'null'
}
/** A bare name: something an import brought in. */
export interface NameNode extends NodeBase {
  kind: 'name'
  name: string
}
export interface ArrayNode extends NodeBase {
  kind: 'array'
  items: ValueNode[]
  /** Comments before the closing bracket, belonging to no item. */
  inner: Comment[]
}
export interface ObjectEntry extends NodeBase {
  key: string
  keySpan: Span
  value: ValueNode
  /** Written `get key() { return [ … ] }`, which lets a definition name itself. */
  getter?: true
}
export interface ObjectNode extends NodeBase {
  kind: 'object'
  entries: ObjectEntry[]
  inner: Comment[]
}

/** `extensionField('acme-forms/postcode', { … })`: the one call a definition holds (story 750). */
export interface ExtensionFieldNode extends NodeBase {
  kind: 'extensionField'
  name: StringNode
  settings?: ObjectNode
}

export type ValueNode =
  | StringNode
  | NumberNode
  | BooleanNode
  | NullNode
  | NameNode
  | ArrayNode
  | ObjectNode
  | ExtensionFieldNode

export interface ImportNode extends Span {
  typeOnly: boolean
  names: { name: string; span: Span }[]
  from: string
  fromSpan: Span
  leading: Comment[]
}

export interface DefinitionSyntax {
  imports: ImportNode[]
  /** The exported name, which is the definition's alias. */
  name: string
  nameSpan: Span
  /** The function called: `pageType`, `dataType` and the rest. */
  helper: string
  helperSpan: Span
  argument: ObjectNode
  /** The whole `export const … = …(…)` statement. */
  statement: Span
  leading: Comment[]
  /** Comments after the statement. */
  trailing: Comment[]
}

/** One `export const name = helper(…)` of a file that holds several, or whose call takes a list. */
export interface DefinitionStatement {
  name: string
  nameSpan: Span
  helper: string
  helperSpan: Span
  argument: ObjectNode | ArrayNode
  statement: Span
  leading: Comment[]
}

/** A file of imports and one or more exported calls: `languages.ts`, `domains.ts`. */
export interface DefinitionModule {
  imports: ImportNode[]
  definitions: DefinitionStatement[]
  trailing: Comment[]
}

/** A content file (story 504): imports, then `export default helper(type, { … })`. */
export interface ContentModule {
  imports: ImportNode[]
  helper: string
  helperSpan: Span
  /** The type it is written against, where the helper takes one. */
  subject?: NameNode
  argument: ObjectNode
  statement: Span
  leading: Comment[]
  trailing: Comment[]
}

/** What makes a form's field an extension's, in place of a data type. */
export const EXTENSION_FIELD_HELPER = 'extensionField'

/** What a definition's file is named after its alias: beside `blogPost.tsx`, `blogPost.type.ts`. */
export const DEFINITION_EXTENSION = '.type.ts'

export class DefinitionSyntaxError extends Error {
  constructor(
    message: string,
    readonly offset: number,
    readonly line: number,
    readonly column: number,
  ) {
    super(message)
  }
}

/** The 1-based line and column of an offset. */
export function positionAt(source: string, offset: number): { line: number; column: number } {
  let line = 1
  let lineStart = 0
  for (let i = 0; i < offset && i < source.length; i++) {
    if (source[i] === '\n') {
      line++
      lineStart = i + 1
    }
  }
  return { line, column: offset - lineStart + 1 }
}

type TokenKind = 'name' | 'string' | 'number' | 'punct' | 'end'

interface Token extends Span {
  kind: TokenKind
  /** A name or a mark as written; a string's or number's value otherwise. */
  text: string
  value?: string | number
  /** Comments since the token before, each with whether it began on that token's line. */
  comments: { comment: Comment; sameLine: boolean }[]
}

const VALUE = 'a string, a number, true, false, null, a list, an object or an imported name'

const NAME_START = /[A-Za-z_$]/
const NAME_PART = /[A-Za-z0-9_$]/
const NUMBER = /^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/

const ESCAPES: Record<string, string> = {
  n: '\n',
  t: '\t',
  r: '\r',
  b: '\b',
  f: '\f',
  v: '\v',
  '0': '\0',
}

class Lexer {
  private at: number
  private lastEnd = 0

  constructor(
    private readonly source: string,
    from = 0,
  ) {
    this.at = from
  }

  fail(message: string, offset: number): never {
    const { line, column } = positionAt(this.source, offset)
    throw new DefinitionSyntaxError(message, offset, line, column)
  }

  next(): Token {
    const s = this.source
    const comments: Token['comments'] = []
    let newline = false
    for (;;) {
      const c = s[this.at]
      if (c === '\n') {
        newline = true
        this.at++
      } else if (c === ' ' || c === '\t' || c === '\r' || c === '﻿') {
        this.at++
      } else if (c === '/' && s[this.at + 1] === '/') {
        const start = this.at
        let end = s.indexOf('\n', start)
        if (end === -1) end = s.length
        if (s[end - 1] === '\r') end--
        comments.push({
          comment: { start, end, text: s.slice(start, end) },
          sameLine: !newline && this.lastEnd > 0,
        })
        this.at = end
      } else if (c === '/' && s[this.at + 1] === '*') {
        const start = this.at
        const close = s.indexOf('*/', start + 2)
        if (close === -1) this.fail('this comment is never closed', start)
        const end = close + 2
        comments.push({
          comment: { start, end, text: s.slice(start, end) },
          sameLine: !newline && this.lastEnd > 0,
        })
        this.at = end
      } else break
    }
    const start = this.at
    const token = this.read(start)
    this.at = token.end
    this.lastEnd = token.end
    return { ...token, comments }
  }

  private read(start: number): Omit<Token, 'comments'> {
    const s = this.source
    const c = s[start]
    if (c === undefined) return { kind: 'end', text: '', start, end: start }
    if (NAME_START.test(c)) {
      let end = start + 1
      while (end < s.length && NAME_PART.test(s[end] as string)) end++
      return { kind: 'name', text: s.slice(start, end), start, end }
    }
    if (c === '"' || c === "'" || c === '`') return this.string(start, c)
    if (/[0-9]/.test(c)) {
      const match = NUMBER.exec(s.slice(start))
      const text = match?.[0] ?? ''
      const after = s[start + text.length]
      if (!text || (after !== undefined && (NAME_PART.test(after) || after === '.')))
        this.fail('a number is written in plain decimal, as 12 or 1.5', start)
      return { kind: 'number', text, value: Number(text), start, end: start + text.length }
    }
    if (s.startsWith('...', start)) return { kind: 'punct', text: '...', start, end: start + 3 }
    if (s.startsWith('=>', start)) return { kind: 'punct', text: '=>', start, end: start + 2 }
    return { kind: 'punct', text: c, start, end: start + 1 }
  }

  private string(start: number, quote: string): Omit<Token, 'comments'> {
    const s = this.source
    let value = ''
    let i = start + 1
    // Taken a run at a time: a character at a time leaves a string behind for each (story 819).
    let run = i
    for (;;) {
      const c = s[i]
      if (c === undefined) this.fail('this string is never closed', start)
      if (c === quote) break
      if (c === '\n' && quote !== '`') this.fail('this string is never closed', start)
      if (quote === '`' && c === '$' && s[i + 1] === '{')
        this.fail('a string cannot hold `$' + '{…}`: a definition has no computed values', i)
      if (c !== '\\') {
        i++
        continue
      }
      value += s.slice(run, i)
      const e = s[i + 1]
      if (e === undefined) this.fail('this string is never closed', start)
      if (e === 'u' || e === 'x') {
        const braced = e === 'u' && s[i + 2] === '{'
        const close = braced ? s.indexOf('}', i) : -1
        const hex = braced
          ? s.slice(i + 3, close === -1 ? i + 3 : close)
          : s.slice(i + 2, i + 2 + (e === 'u' ? 4 : 2))
        const wanted = braced
          ? hex.length > 0 && hex.length <= 6
          : hex.length === (e === 'u' ? 4 : 2)
        if (!wanted || !/^[0-9a-fA-F]+$/.test(hex) || Number.parseInt(hex, 16) > 0x10ffff)
          this.fail('this escape is not a character', i)
        value += String.fromCodePoint(Number.parseInt(hex, 16))
        i = braced ? close + 1 : i + 2 + hex.length
        run = i
        continue
      }
      if (e === '\n') {
        i += 2
        run = i
        continue
      }
      if (e === '\r' && s[i + 2] === '\n') {
        i += 3
        run = i
        continue
      }
      value += ESCAPES[e] ?? e
      i += 2
      run = i
    }
    value += s.slice(run, i)
    return { kind: 'string', text: s.slice(start, i + 1), value, start, end: i + 1 }
  }
}

class Parser {
  private readonly lexer: Lexer
  private token: Token

  constructor(
    source: string,
    private readonly content = false,
    from = 0,
    /** Whether a value may be `module.name`, as an action is named. */
    private readonly members = false,
  ) {
    this.lexer = new Lexer(source, from)
    this.token = this.lexer.next()
  }

  private fail(message: string, token: Token = this.token): never {
    return this.lexer.fail(message, token.start)
  }

  private advance(): Token {
    const was = this.token
    this.token = this.lexer.next()
    return was
  }

  private is(text: string, kind: TokenKind = 'punct'): boolean {
    return this.token.kind === kind && this.token.text === text
  }

  private shown(token: Token = this.token): string {
    return token.kind === 'end' ? 'the end of the file' : `\`${token.text}\``
  }

  private expect(text: string, kind: TokenKind = 'punct'): Token {
    if (!this.is(text, kind)) this.fail(`expected \`${text}\`, found ${this.shown()}`)
    return this.advance()
  }

  private name(what: string): Token {
    if (this.token.kind !== 'name') this.fail(`expected ${what}, found ${this.shown()}`)
    return this.advance()
  }

  /** The comments waiting before the current token, split by whether they finish the line before. */
  private take(): { trailing?: Comment; leading: Comment[] } {
    const waiting = this.token.comments
    this.token.comments = []
    const first = waiting[0]
    if (first?.sameLine)
      return { trailing: first.comment, leading: waiting.slice(1).map((c) => c.comment) }
    return { leading: waiting.map((c) => c.comment) }
  }

  private importsOf(): { imports: ImportNode[]; leading: Comment[] } {
    const imports: ImportNode[] = []
    let leading = this.take().leading
    while (this.is('import', 'name')) {
      imports.push(this.importStatement(leading))
      leading = this.take().leading
    }
    return { imports, leading }
  }

  file(): DefinitionSyntax {
    const { imports, leading } = this.importsOf()
    if (!this.is('export', 'name'))
      this.fail(
        this.token.kind === 'end'
          ? 'a definition exports one thing: `export const name = pageType({ … })`'
          : `expected an import or \`export const\`, found ${this.shown()}: a definition is imports and one exported call`,
      )
    const statement = this.statement(leading, false)
    const after = this.take()
    if (this.token.kind !== 'end')
      this.fail(
        `found ${this.shown()} after the definition: a file holds one definition and nothing else`,
      )
    return {
      imports,
      ...statement,
      argument: statement.argument as ObjectNode,
      trailing: [...(after.trailing ? [after.trailing] : []), ...after.leading],
    }
  }

  module(): DefinitionModule {
    const { imports, leading: first } = this.importsOf()
    const definitions: DefinitionStatement[] = []
    let leading = first
    for (;;) {
      if (!this.is('export', 'name'))
        this.fail(
          this.token.kind === 'end'
            ? 'nothing is exported: write `export const name = …(…)`'
            : `expected \`export const\`, found ${this.shown()}: this file is imports and exported calls`,
        )
      const statement = this.statement(leading, true)
      if (definitions.some((d) => d.name === statement.name))
        this.lexer.fail(`\`${statement.name}\` is exported twice`, statement.nameSpan.start)
      definitions.push(statement)
      const after = this.take()
      if (this.token.kind === 'end')
        return {
          imports,
          definitions,
          trailing: [...(after.trailing ? [after.trailing] : []), ...after.leading],
        }
      leading = after.leading
    }
  }

  contentModule(): ContentModule {
    const { imports, leading } = this.importsOf()
    if (!this.is('export', 'name'))
      this.fail(
        this.token.kind === 'end'
          ? 'nothing is exported: write `export default page(type, { … })`'
          : `expected \`export default\`, found ${this.shown()}: this file is imports and one exported call`,
      )
    const start = this.advance().start
    if (!this.is('default', 'name'))
      this.fail('a content file exports its item as `export default page(type, { … })`')
    this.advance()
    const helper = this.name('the function that makes the item, such as `page`')
    this.expect('(')
    let subject: NameNode | undefined
    if (this.token.kind === 'name') {
      const t = this.advance()
      subject = { kind: 'name', name: t.text, start: t.start, end: t.end, leading: [] }
      if (!this.is(','))
        this.fail(
          `expected \`,\` and the item, found ${this.shown()}: \`${helper.text}(type, { … })\``,
        )
      this.advance()
    }
    if (!this.is('{')) this.fail(`expected an object, found ${this.shown()}`)
    const argument = this.object()
    if (this.is(',')) this.advance()
    let end = this.expect(')').end
    if (this.is(';')) end = this.advance().end
    const after = this.take()
    if (this.token.kind !== 'end')
      this.fail(`expected the end of the file, found ${this.shown()}: a content file is one item`)
    return {
      imports,
      helper: helper.text,
      helperSpan: { start: helper.start, end: helper.end },
      ...(subject ? { subject } : {}),
      argument,
      statement: { start, end },
      leading,
      trailing: [...(after.trailing ? [after.trailing] : []), ...after.leading],
    }
  }

  /** `({ … }` of a call, and whether anything but the object is handed to it. */
  callObject(): { argument: ObjectNode; more: boolean } {
    this.expect('(')
    if (!this.is('{')) this.fail(`expected an object, found ${this.shown()}`)
    const argument = this.object()
    if (this.is(')')) return { argument, more: false }
    this.expect(',')
    return { argument, more: !this.is(')') }
  }

  private statement(leading: Comment[], lists: boolean): DefinitionStatement {
    const start = this.advance().start
    if (this.is('default', 'name'))
      this.fail('a definition is exported by name, as `export const name = …`')
    this.expect('const', 'name')
    const name = this.name("the definition's name")
    if (this.is(':')) this.fail('a definition takes its type from the function it calls')
    this.expect('=')
    const helper = this.name('the function that makes the definition, such as `pageType`')
    // `dataType<Value>({ … })` says what the data type holds (story 499): for the compiler alone.
    if (this.is('<')) {
      if (helper.text !== 'dataType')
        this.fail(`\`${helper.text}\` takes no type: only \`dataType<Value>({ … })\` does`)
      this.typeArgument(helper.text)
    }
    if (!this.is('('))
      this.fail(
        `expected \`(\`, found ${this.shown()}: a definition is one call, as \`${helper.text}({ … })\``,
      )
    this.advance()
    let argument: ObjectNode | ArrayNode
    if (this.is('{')) argument = this.object()
    else if (lists && this.is('[')) argument = this.array()
    else this.fail(`expected ${lists ? 'an object or a list' : 'an object'}, found ${this.shown()}`)
    if (this.is(',')) this.advance()
    let end = this.expect(')').end
    if (this.is(';')) end = this.advance().end
    return {
      name: name.text,
      nameSpan: { start: name.start, end: name.end },
      helper: helper.text,
      helperSpan: { start: helper.start, end: helper.end },
      argument,
      statement: { start, end },
      leading,
    }
  }

  /** Passes over `<Value>`. */
  private typeArgument(helper: string): void {
    let depth = 0
    do {
      if (this.is('<')) depth += 1
      else if (this.is('>')) depth -= 1
      else if (this.token.kind === 'end') this.fail(`the type after \`${helper}\` is not closed`)
      this.advance()
    } while (depth > 0)
  }

  /** What follows `extensionField`: `('acme-forms/postcode', { … })`. */
  private extensionField(base: NodeBase): ExtensionFieldNode {
    const form = `a field from an extension is written \`${EXTENSION_FIELD_HELPER}('acme-forms/postcode', { … })\``
    if (this.is('<')) this.typeArgument(EXTENSION_FIELD_HELPER)
    if (!this.is('(')) this.fail(`expected \`(\`, found ${this.shown()}: ${form}`)
    this.advance()
    if (this.token.kind !== 'string')
      this.fail(`expected the field's name, found ${this.shown()}: ${form}`)
    const name = this.value([]) as StringNode
    let settings: ObjectNode | undefined
    if (this.is(',')) {
      this.advance()
      if (this.is('{')) {
        settings = this.object()
        if (this.is(',')) this.advance()
      } else if (!this.is(')'))
        this.fail(`expected its settings, \`{ … }\`, found ${this.shown()}: ${form}`)
    }
    const { end } = this.expect(')')
    return { ...base, end, kind: 'extensionField', name, ...(settings ? { settings } : {}) }
  }

  private importStatement(leading: Comment[]): ImportNode {
    const start = this.advance().start
    let typeOnly = false
    if (this.is('type', 'name')) {
      typeOnly = true
      this.advance()
    }
    if (!this.is('{'))
      this.fail(`expected \`{\`, found ${this.shown()}: an import names what it brings in`)
    this.advance()
    const names: ImportNode['names'] = []
    while (!this.is('}')) {
      let name = this.name('a name')
      if (name.text === 'type' && this.token.kind === 'name') name = this.advance()
      if (this.is('as', 'name'))
        this.fail('an import keeps its name: a definition is known by the name it is exported as')
      names.push({ name: name.text, span: { start: name.start, end: name.end } })
      if (!this.is('}')) this.expect(',')
    }
    this.advance()
    this.expect('from', 'name')
    if (this.token.kind !== 'string') this.fail(`expected a file's path, found ${this.shown()}`)
    const from = this.advance()
    let end = from.end
    if (this.is(';')) end = this.advance().end
    return {
      typeOnly,
      names,
      from: String(from.value),
      fromSpan: { start: from.start, end: from.end },
      leading,
      start,
      end,
    }
  }

  private value(leading: Comment[]): ValueNode {
    const t = this.token
    const base = { leading, start: t.start, end: t.end }
    if (t.kind === 'string') {
      this.advance()
      return { ...base, kind: 'string', value: String(t.value) }
    }
    if (t.kind === 'number') {
      this.advance()
      return { ...base, kind: 'number', value: Number(t.value) }
    }
    if (this.is('-')) {
      this.advance()
      if (this.token.kind !== 'number') this.fail(`expected a number, found ${this.shown()}`)
      const n = this.advance()
      return { ...base, end: n.end, kind: 'number', value: -Number(n.value) }
    }
    if (this.is('{')) return { ...this.object(), leading }
    if (this.is('[')) return { ...this.array(), leading }
    if (t.kind === 'name') {
      this.advance()
      if (this.content && t.text === 'html' && this.token.kind === 'string') {
        const text = this.advance()
        if (!text.text.startsWith('`'))
          this.fail('`html` tags a backtick string: html`<p>…</p>`', text)
        return { ...base, end: text.end, kind: 'string', value: String(text.value), tag: 'html' }
      }
      if (t.text === 'true' || t.text === 'false')
        return { ...base, kind: 'boolean', value: t.text === 'true' }
      if (t.text === 'null') return { ...base, kind: 'null' }
      if (t.text === 'undefined') this.fail('leave the line out instead of saying `undefined`', t)
      if (t.text === 'function' || t.text === 'async' || t.text === 'new' || t.text === 'class')
        this.fail(`\`${t.text}\` is not allowed: a value is ${VALUE}`, t)
      if (t.text === EXTENSION_FIELD_HELPER && (this.is('(') || this.is('<')))
        return this.extensionField(base)
      if (this.is('(')) this.fail(`a call is not allowed: a value is ${VALUE}`, t)
      if (this.members && this.is('.')) {
        this.advance()
        const member = this.name('a name')
        if (this.is('(')) this.fail(`a call is not allowed: a value is ${VALUE}`, t)
        return { ...base, end: member.end, kind: 'name', name: `${t.text}.${member.text}` }
      }
      if (this.is('.') || this.is('['))
        this.fail(`\`${t.text}\` is used whole, as it was imported: a value is ${VALUE}`, t)
      if (this.is('=>')) this.fail(`a function is not allowed: a value is ${VALUE}`, t)
      return { ...base, kind: 'name', name: t.text }
    }
    if (this.is('...')) this.fail(`a spread is not allowed: a value is ${VALUE}`)
    if (this.is('(')) this.fail(`brackets and functions are not allowed: a value is ${VALUE}`)
    return this.fail(`expected a value, found ${this.shown()}: a value is ${VALUE}`)
  }

  /** What may follow a value: nothing that would compute another. */
  private after(closer: string): void {
    if (this.is(',') || this.is(closer)) return
    if (this.token.kind === 'punct' && '+-*/%?&|<>=!'.includes(this.token.text))
      this.fail(`\`${this.token.text}\` is not allowed: a definition has no computed values`)
    if (this.is('as', 'name') || this.is('satisfies', 'name'))
      this.fail(`\`${this.token.text}\` is not allowed: a value is written as it is`)
    this.fail(`expected \`,\` or \`${closer}\`, found ${this.shown()}`)
  }

  private object(): ObjectNode {
    const open = this.advance()
    const entries: ObjectEntry[] = []
    const seen = new Set<string>()
    for (;;) {
      const before = this.take()
      const last = entries.at(-1)
      if (before.trailing && last && !last.trailing) last.trailing = before.trailing
      else if (before.trailing) before.leading.unshift(before.trailing)
      if (this.is('}'))
        return {
          kind: 'object',
          entries,
          inner: before.leading,
          leading: [],
          start: open.start,
          end: this.advance().end,
        }
      const key = this.token
      if (this.is('...'))
        this.fail('a spread is not allowed: every line of an object is written out')
      if (this.is('[')) this.fail('a computed key is not allowed: a key is a plain name')
      if (key.kind !== 'name' && key.kind !== 'string')
        this.fail(`expected a key or \`}\`, found ${this.shown()}`)
      this.advance()
      if (key.kind === 'name' && key.text === 'get' && this.token.kind === 'name') {
        const entry = this.getter(key, before.leading)
        if (seen.has(entry.key)) this.fail(`\`${entry.key}\` is here twice`, key)
        seen.add(entry.key)
        entries.push(entry)
        if (!this.is(',') && !this.is('}'))
          this.fail(`expected \`,\` or \`}\`, found ${this.shown()}`)
        if (this.is(',')) this.advance()
        continue
      }
      const name = key.kind === 'string' ? String(key.value) : key.text
      if (seen.has(name)) this.fail(`\`${name}\` is here twice`, key)
      seen.add(name)
      if (this.is('(')) this.fail('a function is not allowed: a definition has no functions', key)
      if (this.is(',') || this.is('}'))
        this.fail(`\`${name}\` needs a value: write \`${name}: …\``, key)
      this.expect(':')
      const value = this.value([])
      this.after('}')
      entries.push({
        key: name,
        keySpan: { start: key.start, end: key.end },
        value,
        leading: before.leading,
        start: key.start,
        end: value.end,
      })
      if (this.is(',')) this.advance()
    }
  }

  /**
   * `get key() { return [ … ] }`: the one function a definition holds. It returns a list,
   * or one name, as a form's validator is (story 503).
   */
  private getter(get: Token, leading: Comment[]): ObjectEntry {
    const key = this.advance()
    const form = `a getter is written \`get ${key.text}() { return [ … ] }\``
    for (const mark of ['(', ')', '{'])
      if (this.is(mark)) this.advance()
      else this.fail(`expected \`${mark}\`, found ${this.shown()}: ${form}`)
    if (!this.is('return', 'name')) this.fail(`expected \`return\`, found ${this.shown()}: ${form}`)
    this.advance()
    if (!this.is('[') && this.token.kind !== 'name')
      this.fail(`expected a list, found ${this.shown()}: ${form}`)
    const named = !this.is('[') ? this.shown() : ''
    const value = this.is('[') ? this.array() : this.advanceName()
    if (this.is('(')) this.fail(`expected a list, found ${named}(…): ${form}`)
    if (this.is(';')) this.advance()
    if (!this.is('}')) this.fail(`expected \`}\`, found ${this.shown()}: ${form}`)
    const end = this.advance().end
    return {
      key: key.text,
      keySpan: { start: key.start, end: key.end },
      value,
      getter: true,
      leading,
      start: get.start,
      end,
    }
  }

  /** One name, as a getter may return. */
  private advanceName(): ValueNode {
    const token = this.advance()
    return { kind: 'name', name: token.text, start: token.start, end: token.end, leading: [] }
  }

  private array(): ArrayNode {
    const open = this.advance()
    const items: ValueNode[] = []
    for (;;) {
      const before = this.take()
      const last = items.at(-1)
      if (before.trailing && last && !last.trailing) last.trailing = before.trailing
      else if (before.trailing) before.leading.unshift(before.trailing)
      if (this.is(']'))
        return {
          kind: 'array',
          items,
          inner: before.leading,
          leading: [],
          start: open.start,
          end: this.advance().end,
        }
      if (this.is(',')) this.fail('a list has no empty places')
      const value = this.value(before.leading)
      this.after(']')
      items.push(value)
      if (this.is(',')) this.advance()
    }
  }
}

/** The file's syntax, or a `DefinitionSyntaxError` naming where it leaves the form. */
export function parseDefinition(source: string): DefinitionSyntax {
  return new Parser(source).file()
}

/** A content file: imports, then one `export default` call (story 504). */
export function parseContentModule(source: string): ContentModule {
  return new Parser(source, true).contentModule()
}

/** A file of one or more exported calls, each taking an object or a list. */
export function parseDefinitionModule(source: string): DefinitionModule {
  return new Parser(source).module()
}

/**
 * The object handed to a call whose `(` is at `offset`, and whether more follows it. The
 * rest of the file is not read, so it may be any code. A value may be `module.name`.
 */
export function parseCallObject(
  source: string,
  offset: number,
): { argument: ObjectNode; more: boolean } {
  return new Parser(source, false, offset, true).callObject()
}
