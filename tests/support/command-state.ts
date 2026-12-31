/**
 * What the packages under the CLI keep in a module, for the process a test file's commands
 * share (`command-child.ts`). `tests/command.test.ts` finds each such file and holds this
 * list to it. A WeakMap is not one: its keys go with the command that made them.
 */
import { Glob } from 'bun'

export const KEEPS_STATE: readonly string[] = [
  'packages/api-management/src/audit.ts',
  'packages/contracts/src/spec.ts',
  'packages/core/src/stop-points.ts',
  'packages/crombolo/src/testing.ts',
  'packages/data/src/audit.ts',
  'packages/data/src/main-checkpoint.ts',
  'packages/data/src/query.ts',
  'packages/data/src/search-providers.ts',
  'packages/render/src/context.ts',
  'packages/render/src/developer-lines.ts',
  'packages/render/src/developer-render.ts',
  'packages/render/src/form-component.ts',
  'packages/schema/src/content-definitions.ts',
  'packages/schema/src/value-migrations.ts',
  'packages/server/src/bundle-api.ts',
  'packages/server/src/components.ts',
  'packages/server/src/cron.ts',
  'packages/server/src/editor-types.ts',
  'packages/server/src/folder-note.ts',
  'packages/server/src/imaging.ts',
  'packages/server/src/island-builds.ts',
  'packages/server/src/middleware.ts',
  'packages/server/src/public-bytes.ts',
  'packages/server/src/schema-follow.ts',
  'packages/server/src/sigstore.ts',
  'packages/server/src/table-rows-files.ts',
  'packages/server/src/tailwind.ts',
  'packages/server/src/telemetry.ts',
  'packages/transfer/src/public.ts',
  'packages/transfer/src/xml.ts',
]

/** Files loaded only in a process of their own. */
const OWN_PROCESS = /-child\.ts$/

interface Kept {
  variables: string[]
  collections: string[]
}

/** The variables a module may set again, and the collections it adds to. */
export function kept(source: string): Kept {
  const variables = [...source.matchAll(/^(?:export )?let (\w+)/gm)].map((m) => m[1] as string)
  const collections = [...source.matchAll(/^(?:export )?const (\w+)\b(.*)/gm)]
    .filter(([, name, rest]) => {
      if (/= (new Weak|globalThis)|= \//.test(rest as string)) return false
      return new RegExp(
        `(?<![\\w.])${name}(\\.(add|set|delete|clear|push|splice|shift|pop|unshift)\\(|(\\.\\w+|\\[[^\\]]+\\]) (\\?\\?|\\|\\||\\+)?= )`,
      ).test(source)
    })
    .map((m) => m[1] as string)
  return { variables, collections }
}

/** One thing a module keeps: `take` notes what it is now, `back` puts that back. */
export interface Keeper {
  take(): void
  back(): void
}

type Many = Map<unknown, unknown> | Set<unknown> | unknown[] | Record<string, unknown>

/** A collection's keeper: the same Map, Set, array or object, its entries as they were. */
export function collectionKeeper(held: Many): Keeper {
  let was: Many = held
  return {
    take: () => {
      if (held instanceof Map) was = new Map(held)
      else if (held instanceof Set) was = new Set(held)
      else was = Array.isArray(held) ? [...held] : { ...held }
    },
    back: () => {
      if (held instanceof Map) {
        held.clear()
        for (const [key, value] of was as Map<unknown, unknown>) held.set(key, value)
      } else if (held instanceof Set) {
        held.clear()
        for (const value of was as Set<unknown>) held.add(value)
      } else if (Array.isArray(held)) held.splice(0, held.length, ...(was as unknown[]))
      else {
        for (const key of Object.keys(held)) delete held[key]
        Object.assign(held, was)
      }
    },
  }
}

export const KEEPERS = Symbol.for('crombolo.test.keepers')

/** The module, telling `command-child.ts` what it keeps as it loads. */
export function toldOf(source: string): string {
  const { variables, collections } = kept(source)
  const told = [
    ...variables.map((name) => `variable(() => ${name}, (was: any) => { ${name} = was })`),
    ...collections.map((name) => `collection(${name})`),
  ]
  return `${source}
{
  const { variable, collection } = (globalThis as any)[Symbol.for('crombolo.test.keepers')]
  ${told.join('\n  ')}
}
`
}

/** Every file under a package's `src` that keeps something, but the CLI's own. */
export async function findKeepsState(root: string): Promise<string[]> {
  const found: string[] = []
  for await (const file of new Glob('packages/*/src/**/*.{ts,tsx}').scan(root)) {
    if (/^packages\/(cli|backoffice[^/]*)\//.test(file) || OWN_PROCESS.test(file)) continue
    const { variables, collections } = kept(await Bun.file(`${root}/${file}`).text())
    if (variables.length + collections.length > 0) found.push(file)
  }
  return found.sort()
}
