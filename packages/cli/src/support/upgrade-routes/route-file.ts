/**
 * A file of the site's that makes or lists routes, as it is once each route is exported by its own
 * name and no list is left (story 768): what a module in `components/routes/` has to be.
 */
import { closingToken } from '@crombolo/core'
import {
  giveRoutes,
  type ListItem,
  literalAt,
  pathOf,
  type RouteList,
  readList,
  usedOutside,
  variableNamed,
} from './lists.ts'
import {
  edited,
  importKeeping,
  namesUsed,
  type SiteModule,
  type Statement,
  wholeLines,
  withComment,
} from './module.ts'
import { exportForRoute } from './names.ts'
import type { SiteCode } from './site-code.ts'

/** Why a route is left in the config, and what to write. */
export interface Why {
  reason: string
  write: string
}

export class RouteLeft extends Error {
  constructor(readonly why: Why) {
    super(why.reason)
  }
}

export const LIST_BY_NAME =
  'each route by name in a plain list, as `routes: [records, hours]`, then run this again'

/** What tells the config's routes apart, by the routes themselves. */
export interface Listed {
  /** The routes a value is, by their place in the config's list; undefined for anything else. */
  of(value: unknown): number[] | undefined
  path(route: number): string
}

export interface RouteFile {
  file: string
  /** Every route of the config's it makes, lists or passes on. */
  routes: Set<number>
  /** Those it makes, by what each is exported as. */
  own: Map<number, string>
  /** Its text once edited. */
  text: string
  /** Nothing is left in it but imports. */
  empty: boolean
  /** It exports something besides, so it is no module of routes. */
  others: boolean
}

/** What a module's imports are, by the name each has in it. */
export async function importedValues(
  code: SiteCode,
  file: string,
  module: SiteModule,
  load: (from: string, specifier: string) => Promise<Record<string, unknown> | undefined>,
): Promise<Map<string, { value: unknown; target: string | undefined }>> {
  const out = new Map<string, { value: unknown; target: string | undefined }>()
  for (const { kind, bindings, specifier } of module.statements) {
    if (kind !== 'import' || specifier === undefined) continue
    if (bindings.every(({ typeOnly }) => typeOnly)) continue
    const named = module.tokens[specifier]?.text.slice(1, -1) as string
    const from = await load(file, named)
    if (!from) continue
    for (const { name, as, typeOnly } of bindings)
      if (!typeOnly)
        out.set(as, {
          value: name === '*' ? from : from[name],
          target: code.resolve(file, named),
        })
  }
  return out
}

export const valueAt =
  (values: ReadonlyMap<string, { value: unknown }>) =>
  ([name = '', ...rest]: readonly string[]): unknown =>
    rest.reduce<unknown>(
      (value, key) => (value as Record<string, unknown> | undefined)?.[key],
      values.get(name)?.value,
    )

const listsOne = (listed: Listed, value: unknown) =>
  Array.isArray(value) ? value.length > 0 && listed.of(value) !== undefined : false

/** Reads one, `exports` being what it exported as the config loaded it. */
export async function readRouteFile(
  code: SiteCode,
  file: string,
  exports: Readonly<Record<string, unknown>>,
  listed: Listed,
  load: (from: string, specifier: string) => Promise<Record<string, unknown> | undefined>,
): Promise<RouteFile> {
  const routes = new Set(Object.values(exports).flatMap((value) => listed.of(value) ?? []))
  const own = new Map<number, string>()
  const only = (value: unknown) =>
    Array.isArray(value) ? undefined : (listed.of(value)?.[0] as number | undefined)
  // Among the components already, so it stays where it is, and what it exports is exported again.
  if (code.isComponent(file)) {
    for (const [name, value] of Object.entries(exports)) {
      const route = only(value)
      if (route !== undefined && name !== 'default' && !own.has(route)) own.set(route, name)
    }
    return { file, routes, own, text: code.text(file), empty: false, others: true }
  }
  const module = code.module(file)
  const cannot = (what: string): never => {
    throw new RouteLeft({ reason: `${file} ${what}`, write: LIST_BY_NAME })
  }
  if (!module) return cannot('cannot be read')
  const { source, tokens, statements } = module
  const imported = await importedValues(code, file, module, load)
  const edits: Array<{ start: number; end: number; text: string }> = []
  const gone: Array<[number, number]> = []
  const hoisted: Array<[number, number]> = []
  const exporting = new Set<Statement>()
  const taken = new Set(tokens.filter(({ kind }) => kind === 'word').map(({ text }) => text))
  let others = false
  const offsets = ({ from, to }: { from: number; to: number }) =>
    [tokens[from]?.start as number, tokens[to - 1]?.end as number] as const
  const replace = (statement: Statement, text: string) => {
    const [start, end] = offsets(statement)
    gone.push([statement.from, statement.to])
    if (text) edits.push({ start, end, text })
    else {
      const [from, to] = wholeLines(source, withComment(source, start), end)
      edits.push({ start: from, end: to, text: '' })
    }
  }
  const fresh = (route: number) => {
    const name = exportForRoute(listed.path(route), taken)
    taken.add(name)
    return name
  }

  /** What a list's own routes are written as in its place. */
  const outOf = (list: RouteList): string[] =>
    list.items.flatMap((item: ListItem): string[] => {
      const route = only(item.values[0])
      if (item.kind === 'nested') {
        const statement = item.statement as Statement
        const inner = outOf(item.list as RouteList)
        if (usedOutside(module, statement.names[0] as string, [...gone, [item.from, item.to]]))
          cannot(`uses \`${statement.names[0]}\` for more than its routes`)
        replace(statement, inner.join('\n\n'))
        return []
      }
      if (route === undefined) return []
      if (item.kind === 'declared') {
        const statement = item.statement as Statement
        if (!own.has(route)) {
          own.set(route, statement.names[0] as string)
          if (!statement.exported) exporting.add(statement)
        }
        return []
      }
      if (item.kind === 'imported') {
        const [name = '', ...rest] = item.path as string[]
        // One of a package's is exported again; one of the site's is at home in its own file.
        if (item.spread || rest.length > 0 || imported.get(name)?.target !== undefined) return []
        const as = fresh(route)
        own.set(route, as)
        hoisted.push([item.from, item.to])
        return [`export const ${as} = ${name}`]
      }
      if (item.kind !== 'inline' || own.has(route)) return []
      const name = fresh(route)
      own.set(route, name)
      hoisted.push([item.from, item.to])
      const [start, end] = offsets(item)
      const lead = leadOf(module, item)
      return [`${lead}export const ${name} = ${dedented(module, start, end)}`]
    })

  const takeList = (statement: Statement, values: readonly unknown[], name?: string) => {
    const [from, to] = statement.value ?? [0, 0]
    const open = statement.value && literalAt(module, from, to)
    const list = open === undefined ? undefined : readList(module, open)
    const read = list !== undefined && giveRoutes(list, values, valueAt(imported))
    const written = read ? outOf(list).join('\n\n') : ''
    if (name && usedOutside(module, name, gone)) cannot(`uses \`${name}\` for more than its routes`)
    replace(statement, written)
  }

  const lists: Array<() => void> = []
  for (const statement of statements) {
    const { kind, exported, names, bindings, specifier } = statement
    if (!exported || kind === 'type' || statement.typeOnly) continue
    if (kind === 'variable') {
      for (const name of names) {
        const value = exports[name]
        const route = only(value)
        if (route !== undefined) own.set(route, name)
        else if (listsOne(listed, value)) {
          if (names.length > 1) cannot(`declares \`${name}\` beside something else`)
          lists.push(() => takeList(statement, value as unknown[], name))
        } else others = true
      }
    } else if (kind === 'default') {
      const [from, to] = statement.value as [number, number]
      const value = exports.default
      const route = only(value)
      const path = pathOf(module, from, to)
      const variable = path?.length === 1 ? variableNamed(module, path[0] as string) : undefined
      if (route === undefined && !listsOne(listed, value)) others = true
      else if (variable?.value && variable.names.length === 1) {
        replace(statement, '')
        const name = variable.names[0] as string
        if (route !== undefined) {
          if (!variable.exported) {
            own.set(route, name)
            exporting.add(variable)
          }
        } else if (!variable.exported)
          lists.push(() => takeList(variable, value as unknown[], name))
      } else if (path && imported.get(path[0] as string)?.target !== undefined)
        replace(statement, '')
      else if (route !== undefined) {
        const name = fresh(route)
        own.set(route, name)
        edits.push({
          start: tokens[statement.from]?.start as number,
          end: tokens[from]?.start as number,
          text: `export const ${name} = `,
        })
      } else lists.push(() => takeList(statement, value as unknown[]))
    } else if (kind === 'reexport') {
      const target =
        specifier === undefined
          ? undefined
          : code.resolve(file, tokens[specifier]?.text.slice(1, -1) as string)
      const from =
        specifier === undefined
          ? undefined
          : await load(file, tokens[specifier]?.text.slice(1, -1) as string)
      const star = bindings[0]?.name === '*'
      const brought = star
        ? bindings[0]?.as === '*'
          ? Object.keys(from ?? {}).filter((name) => name !== 'default')
          : [bindings[0]?.as as string]
        : bindings.filter(({ typeOnly }) => !typeOnly).map(({ as }) => as)
      const routed = brought.filter((name) => listed.of(exports[name]) !== undefined)
      if (routed.length < brought.length) others = true
      if (routed.length === 0) continue
      const local = (name: string) => {
        const was = bindings.find(({ as }) => as === name)?.name ?? name
        return specifier === undefined && imported.get(was)?.target === undefined
      }
      if (routed.length === brought.length && (target !== undefined || !routed.some(local)))
        replace(statement, '')
      else if (specifier === undefined || target === undefined)
        for (const name of routed) {
          const route = only(exports[name])
          if (route === undefined || name === 'default')
            cannot('exports its routes in a way that cannot be read')
          else if (!own.has(route)) own.set(route, name)
        }
    } else others = true
  }
  for (const take of lists) take()
  for (const { from } of exporting) {
    const start = tokens[from]?.start as number
    edits.push({ start, end: start, text: 'export ' })
  }
  // An import goes where only what was taken out used it.
  for (const statement of statements) {
    if (statement.kind !== 'import' || statement.bindings.length === 0) continue
    const unused = new Set(
      statement.names.filter(
        (name) =>
          gone.some(([from, to]) => namesUsed(module, from, to, new Set([name])).size > 0) &&
          !hoisted.some(([from, to]) => namesUsed(module, from, to, new Set([name])).size > 0) &&
          !usedOutside(module, name, gone),
      ),
    )
    if (unused.size === 0) continue
    const kept = importKeeping(module, statement, ({ as }) => !unused.has(as))
    const [start, end] = offsets(statement)
    if (kept) edits.push({ start, end, text: kept })
    else {
      const [from, to] = wholeLines(source, start, end)
      edits.push({ start: from, end: to, text: '' })
    }
  }
  if (own.size === 0 && !others && statements.some(({ kind }) => kind === 'type')) others = true
  const removed = new Set(gone.map(([from]) => from))
  const empty =
    own.size === 0 &&
    !others &&
    statements.every(({ kind, from }) => kind === 'import' || removed.has(from))
  return { file, routes, own, text: `${edited(source, edits).trim()}\n`, empty, others }
}

/** The comment above an item of a list, or after it on its line, as lines of their own. */
export function leadOf(module: SiteModule, { from, to }: { from: number; to: number }): string {
  const { source, tokens } = module
  const start = tokens[from]?.start as number
  const above = source
    .slice(tokens[from - 1]?.end as number, start)
    .replace(/^[^\n]*(?=\n)/, (rest) => (tokens[from - 1]?.text === '[' ? rest : ''))
  const after = afterItem(module, to)
  return [...above.split('\n'), after]
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `${line}\n`)
    .join('')
}

/** The comment that follows an item on its own line. */
export function afterItem({ source, tokens }: SiteModule, to: number): string {
  const comma = tokens[to]?.text === ',' ? tokens[to] : tokens[to - 1]
  const line = /^[ \t]*(\/\/[^\n]*)/.exec(source.slice(comma?.end))
  return line?.[1] ?? ''
}

/** Code taken out of where it was indented; what is inside a template keeps its spaces. */
export function dedented({ source, tokens }: SiteModule, start: number, end: number): string {
  const line = source.lastIndexOf('\n', start - 1) + 1
  const indent = /^[ \t]*/.exec(source.slice(line))?.[0].length ?? 0
  const kept = tokens.filter(
    ({ kind, text, start: at }) => kind === 'template' && text.includes('\n') && at < end,
  )
  let out = ''
  for (let at = start; at < end; ) {
    const next = source.indexOf('\n', at)
    if (next < 0 || next >= end) return out + source.slice(at, end)
    out += source.slice(at, next + 1)
    at = next + 1
    if (!kept.some(({ start: from, end: to }) => from < at && at <= to))
      for (let n = 0; n < indent && /[ \t]/.test(source[at] ?? ''); n++) at++
  }
  return out
}

/** Whether the bracket at `open` closes with nothing in it. */
export const isEmptyList = ({ tokens }: SiteModule, open: number): boolean =>
  closingToken(tokens, open) === open + 1
