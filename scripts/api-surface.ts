/**
 * The supported API's surface (story 173): every name each entry point of
 * `@crombolo/crombolo` exports, read from its source, for the committed
 * snapshot in `docs/api/surface.json`. `docs/api.md`.
 *
 *   bun run api:snapshot   rewrite the snapshot after a deliberate change
 *
 * Names, not signatures: the entry points are explicit export lists, so the
 * names are exactly what a consumer can import. A wildcard export is refused,
 * because it would make another package's internals part of the promise. The
 * JSX runtimes are the exception: their names are the JSX compiler's contract.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { formatted, generateStep } from './generated.ts'
import { ROOT } from './packages.ts'

export const UMBRELLA = join(ROOT, 'packages/crombolo')
export const SNAPSHOT = join(ROOT, 'docs/api/surface.json')

/** Entry points whose surface is the JSX compiler's, not ours. */
const JSX_RUNTIMES = /(^|\/)(loose\/)?jsx(-dev)?-runtime$/

export interface EntrySurface {
  /** Every exported name, in order; a type-only one prefixed `type `. */
  names: string[]
  /** The names marked `@deprecated` where they are exported. */
  deprecated: string[]
  /** Story 785: the names marked `@mayChange`, which a minor release may change; absent where none. */
  mayChange?: string[]
}

export type Surface = Record<string, EntrySurface>

/** The umbrella's entry points: its `exports` map, less the JSX runtimes. */
export function entryPoints(): Record<string, string> {
  const manifest = JSON.parse(readFileSync(join(UMBRELLA, 'package.json'), 'utf8')) as {
    exports: Record<string, string>
  }
  return Object.fromEntries(
    Object.entries(manifest.exports)
      .filter(([subpath]) => !JSX_RUNTIMES.test(subpath))
      .map(([subpath, file]) => [
        subpath === '.' ? '@crombolo/crombolo' : `@crombolo/crombolo/${subpath.slice(2)}`,
        join(UMBRELLA, file),
      ]),
  )
}

const STATEMENT =
  /(\/\*\*(?:(?!\*\/)[\s\S])*\*\/\s*)?export\s+(type\s+)?(\*|\{[^}]*\}|(?:async\s+)?(?:function|const|let|class|interface|type|enum)\s+[A-Za-z_$][\w$]*)/g

/** One entry point's names, or the reasons it cannot have a surface. */
export function readSurface(file: string): { surface: EntrySurface; problems: string[] } {
  const source = readFileSync(file, 'utf8').replace(/\/\/[^\n]*/g, '')
  const names: string[] = []
  const deprecated: string[] = []
  const mayChange: string[] = []
  const problems: string[] = []
  for (const match of source.matchAll(STATEMENT)) {
    const doc = match[1]
    const typeOnly = match[2]
    const what = match[3] as string
    const isDeprecated = Boolean(doc?.includes('@deprecated'))
    const changes = Boolean(doc?.includes('@mayChange'))
    if (what === '*') {
      problems.push(`${file} exports * from another module: list the names instead`)
      continue
    }
    const found: string[] = []
    if (what.startsWith('{')) {
      for (const part of what.slice(1, -1).split(',')) {
        const spec = part.trim()
        if (!spec) continue
        const isType = Boolean(typeOnly) || spec.startsWith('type ')
        const name = (
          spec
            .replace(/^type\s+/, '')
            .split(/\s+as\s+/)
            .at(-1) as string
        ).trim()
        found.push(`${isType ? 'type ' : ''}${name}`)
      }
    } else {
      const [, kind, name] =
        what.match(/(function|const|let|class|interface|type|enum)\s+(\S+)$/) ?? []
      if (kind && name)
        found.push(`${kind === 'interface' || kind === 'type' ? 'type ' : ''}${name}`)
    }
    for (const name of found) {
      names.push(name)
      if (isDeprecated) deprecated.push(name.replace(/^type /, ''))
      if (changes) mayChange.push(name.replace(/^type /, ''))
    }
  }
  const sort = (list: string[]) =>
    [...new Set(list)].sort((a, b) =>
      a.replace(/^type /, '').localeCompare(b.replace(/^type /, '')),
    )
  return {
    surface: {
      names: sort(names),
      deprecated: sort(deprecated),
      ...(mayChange.length > 0 ? { mayChange: sort(mayChange) } : {}),
    },
    problems,
  }
}

/** The whole supported surface, read now. */
export function currentSurface(): { surface: Surface; problems: string[] } {
  const surface: Surface = {}
  const problems: string[] = []
  for (const [entry, file] of Object.entries(entryPoints())) {
    const read = readSurface(file)
    surface[entry] = read.surface
    problems.push(...read.problems)
  }
  return { surface, problems }
}

/** Each addition to and removal from the surface, and each mark given or taken away, a line each. */
export function surfaceChanges(before: Surface, after: Surface): string[] {
  const lines: string[] = []
  for (const entry of [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()) {
    const old = before[entry]
    const now = after[entry]
    if (!old) lines.push(`+ ${entry}, a new entry point`)
    if (!now) lines.push(`- ${entry}, the whole entry point`)
    const without = (list: readonly string[] = [], other: readonly string[] = []) =>
      list.filter((name) => !other.includes(name))
    for (const name of without(now?.names, old?.names)) lines.push(`+ ${entry}: ${name}`)
    for (const name of without(old?.names, now?.names)) lines.push(`- ${entry}: ${name}`)
    const left = new Set(now?.names.map((name) => name.replace(/^type /, '')))
    for (const [mark, said] of [
      ['deprecated', '@deprecated'],
      ['mayChange', '@mayChange'],
    ] as const) {
      for (const name of without(now?.[mark], old?.[mark]))
        lines.push(`~ ${entry}: ${name} is now ${said}`)
      for (const name of without(old?.[mark], now?.[mark]))
        if (left.has(name)) lines.push(`~ ${entry}: ${name} is no longer ${said}`)
    }
  }
  return lines
}

/** What the API changed from, for the notes; a snapshot a merge left broken is only said to be. */
function changesFromSnapshot(surface: Surface): string[] {
  if (!existsSync(SNAPSHOT)) return surfaceChanges({}, surface)
  let before: Surface
  try {
    before = JSON.parse(readFileSync(SNAPSHOT, 'utf8'))
  } catch {
    return ['the snapshot there could not be read: see what the API changed with `git diff`']
  }
  return surfaceChanges(before, surface)
}

if (import.meta.main)
  await generateStep(() => {
    const { surface, problems } = currentSurface()
    if (problems.length > 0) throw new Error(problems.join('\n'))
    const changes = changesFromSnapshot(surface)
    return {
      files: new Map([[SNAPSHOT, formatted(SNAPSHOT, JSON.stringify(surface, null, 2))]]),
      notes:
        changes.length > 0
          ? ['What extensions and sites rely on changed (docs/api.md):', ...changes]
          : [],
    }
  })
