/**
 * Story 770: the middleware a site keeps under `components/middleware/`, read with each snapshot
 * of the components, run where its config lists `componentMiddleware()`, and turned off and on
 * without a change to code. docs/rendering.md, "Middleware kept with the components".
 */
import {
  isComponentMiddleware,
  type Matcher,
  MIDDLEWARE_DIR,
  MIDDLEWARE_STAGES,
  type Middleware,
  type MiddlewareChain,
  type MiddlewareStage,
} from '@crombolo/common'
import {
  appendCacheInstruction,
  type Db,
  Locks,
  readKeyValue,
  writeKeyValue,
} from '@crombolo/data/store'
import {
  byOrder,
  type GenerationMiddleware,
  type LoadedMiddleware,
  loadMiddleware,
} from '@crombolo/render'
import type { CromboloConfig } from './config.ts'
import { type AnyMiddleware, MiddlewareError, middlewareName } from './middleware.ts'
import { withOrder } from './middleware-order.ts'
import { routeModulePaths } from './site-routes.ts'

/** Any site's chain, whatever its contexts are bound to. */
type AnyChain = MiddlewareChain<never, never, never>

/** What runs in one request, by stage, with what a page's copy is known by. */
export interface MiddlewareSet extends Record<MiddlewareStage, readonly AnyMiddleware[]> {
  /** Changes with what runs; empty where no file's does. */
  stamp: string
}

export const NOTHING: MiddlewareSet = { request: [], route: [], page: [], stamp: '' }

const PREFIX = `components/${MIDDLEWARE_DIR}/`

/** Whether a stage's list has `componentMiddleware()` in it. */
export const listsComponents = (chain: AnyChain | undefined, stage: MiddlewareStage): boolean =>
  chain?.[stage]?.some(isComponentMiddleware) ?? false

/** What stops the config's chain being run at all. */
export function chainProblems(chain: AnyChain | undefined): string[] {
  return MIDDLEWARE_STAGES.filter(
    (stage) => (chain?.[stage]?.filter(isComponentMiddleware).length ?? 0) > 1,
  ).map(
    (stage) => `componentMiddleware() is listed twice in the ${stage} stage: list it there once.`,
  )
}

/** One the config lists, under the name it has there whatever the files bring. */
function listed(one: AnyMiddleware, index: number, stage: MiddlewareStage): AnyMiddleware {
  return typeof one === 'function'
    ? ({ name: middlewareName(one, index, stage), handle: one } as AnyMiddleware)
    : one
}

/** The config's chain with the files' middleware in the entry's place. */
export function withComponents(chain: AnyChain | undefined, set: MiddlewareSet): MiddlewareSet {
  const stageOf = (stage: MiddlewareStage) =>
    (chain?.[stage] ?? []).flatMap((one, index) =>
      isComponentMiddleware(one) ? set[stage] : [listed(one, index, stage)],
    )
  return {
    request: stageOf('request'),
    route: stageOf('route'),
    page: stageOf('page'),
    stamp: set.stamp,
  }
}

const serving = new WeakMap<object, () => readonly LoadedMiddleware[] | undefined>()

/** Names what a running server has loaded, for the checks that are given its config. */
export function servesMiddleware(
  config: object,
  now: () => readonly LoadedMiddleware[] | undefined,
): void {
  serving.set(config, now)
}

/** The site's own middleware: the running server's, or as its files have it. */
export const siteMiddlewareNow = async (
  config: Pick<CromboloConfig, 'componentsDir'>,
): Promise<readonly LoadedMiddleware[]> =>
  serving.get(config)?.() ?? (await loadMiddleware(config.componentsDir)).middleware

/** Main's middleware modules, by their path under `components/middleware/`. */
export const middlewareModulePaths = (componentsDir: string): string[] =>
  routeModulePaths(componentsDir, MIDDLEWARE_DIR).sort()

/** Each generation's middleware, loaded as its views are taken, as `routeGenerations` has its routes. */
export function middlewareGenerations(options: {
  /** Off, a module that cannot load holds nothing back: none of them runs. */
  on: boolean
  warn: (message: string) => void
  error: (message: string) => void
}) {
  const byDir = new Map<string, GenerationMiddleware>()
  const warned = new Set<string>()
  return {
    /** The views snapshot's check: what stops this generation's middleware running. */
    async check({ dir }: { dir: string }): Promise<string[]> {
      const found = await loadMiddleware(dir)
      for (const warning of found.warnings)
        if (!warned.has(warning)) {
          warned.add(warning)
          options.warn(warning)
        }
      if ((found.problems.length === 0 || !options.on) && !byDir.has(dir)) byDir.set(dir, found)
      if (options.on) return found.problems
      for (const problem of found.problems) options.error(problem)
      return []
    },
    /** A tree's middleware and what is wrong with it, for a save not made yet. */
    read: loadMiddleware,
    /** The middleware of the generation in this directory, the same list each time. */
    of: (dir: string | undefined): readonly LoadedMiddleware[] | undefined =>
      dir === undefined ? undefined : byDir.get(dir)?.middleware,
    /** Calls `dispose()` of each module of a generation no longer served. */
    async retire(dir: string): Promise<void> {
      await byDir.get(dir)?.dispose(options.error)
    },
  }
}

export const MIDDLEWARE_OFF_KEY = 'Crombolo.ComponentMiddleware.Off'

/** One turned off: by its name, and by where it was, so that a rename does not turn it on. */
export interface TurnedOff {
  name: string
  /** Null once nothing is found there. */
  file: string | null
  exported: string | null
}

const readOff = (raw: string | undefined): TurnedOff[] => {
  if (!raw) return []
  const list: unknown = JSON.parse(raw)
  if (!Array.isArray(list)) throw new Error('it is not a list')
  return list.map(({ name, file, exported }) => ({
    name: String(name),
    file: typeof file === 'string' ? file : null,
    exported: typeof exported === 'string' ? exported : null,
  }))
}

/** What is turned off, as the site's settings keep it. */
export const readTurnedOff = async (db: Db): Promise<TurnedOff[]> =>
  readOff(await readKeyValue(db, MIDDLEWARE_OFF_KEY))

/**
 * Which one each record turns off: the one of its name, else the one at its place, else the only
 * one of its file, where both its name and its export were changed at once.
 */
export function turnedOff(
  records: readonly TurnedOff[],
  loaded: readonly LoadedMiddleware[],
): Map<TurnedOff, LoadedMiddleware> {
  const out = new Map<TurnedOff, LoadedMiddleware>()
  const named = new Set(records.map(({ name }) => name))
  for (const record of records) {
    const here = loaded.filter(({ file }) => file === record.file)
    // One a record names is that record's own, never another's renamed.
    const free = here.filter(({ middleware }) => !named.has(middleware.name))
    const found =
      loaded.find(({ middleware }) => middleware.name === record.name) ??
      free.find(({ exported }) => exported === record.exported) ??
      (here.length === 1 ? free[0] : undefined)
    if (found) out.set(record, found)
  }
  return out
}

/** The records as the files now have them: a rename followed, and one gone kept by its name alone. */
export function followed(
  records: readonly TurnedOff[],
  loaded: readonly LoadedMiddleware[],
): TurnedOff[] {
  const found = turnedOff(records, loaded)
  const names = new Set<string>()
  const now = records.map((record) => {
    const one = found.get(record)
    return one
      ? { name: one.middleware.name, file: one.file, exported: one.exported }
      : { name: record.name, file: null, exported: null }
  })
  return now.filter(({ name }) => !names.has(name) && names.add(name))
}

const same = (a: readonly TurnedOff[], b: readonly TurnedOff[]) =>
  JSON.stringify(a) === JSON.stringify(b)

/** What runs of these, by stage: those of a stage the config lists the entry in go into `stamp`. */
export function middlewareSet(
  chain: AnyChain | undefined,
  loaded: readonly LoadedMiddleware[],
  without: ReadonlySet<LoadedMiddleware>,
  /** What else the stamp changes with. */
  of: string,
): MiddlewareSet {
  const running = loaded.filter((one) => !without.has(one))
  const stageOf = (stage: MiddlewareStage) =>
    running.map(({ middleware }) => middleware).filter((one) => one.stage === stage)
  const names = running
    .filter(({ middleware }) => listsComponents(chain, middleware.stage))
    .map(({ middleware }) => middleware.name)
  return {
    request: stageOf('request'),
    route: stageOf('route'),
    page: stageOf('page'),
    stamp: names.length === 0 ? '' : Bun.hash([of, ...names].join('\u0000')).toString(36),
  }
}

/** What runs of the site's own middleware, and what is turned off. */
export function createSiteMiddleware(options: {
  db: Db
  nodeId: string
  chain: AnyChain | undefined
  /** `CROMBOLO_COMPONENT_MIDDLEWARE`. */
  on: boolean
  componentsDir: string
  /** The generation served now, and what of it was loaded. */
  generation: () => { hash?: string; dir?: string; loaded?: readonly LoadedMiddleware[] }
  error: (message: string) => void
}) {
  const { db, chain, on } = options
  let off: readonly TurnedOff[] = []
  let reading: Promise<unknown> = Promise.resolve()
  let kept: { loaded: readonly LoadedMiddleware[]; off: readonly TurnedOff[]; set: MiddlewareSet }

  const isListed = MIDDLEWARE_STAGES.some((stage) => listsComponents(chain, stage))
  const offNow = (loaded: readonly LoadedMiddleware[]) => new Set(turnedOff(off, loaded).values())

  /** One reading at a time, so that an older answer never replaces a newer. */
  const inTurn = <T>(run: () => Promise<T>): Promise<T> => {
    const next = reading.then(run)
    reading = next.catch(() => {})
    return next
  }

  /** Reads what is turned off; what was known stays where that fails. */
  const load = () =>
    inTurn(async () => {
      try {
        off = await readTurnedOff(db)
      } catch (error) {
        options.error(
          `Which middleware is turned off could not be read: ${(error as Error).message}`,
        )
      }
    })

  const change = (next: (records: TurnedOff[]) => TurnedOff[]) =>
    inTurn(() =>
      db.locks.withLock(Locks.KeyValues, async () => {
        const before = await readTurnedOff(db)
        const after = next(before)
        if (!same(before, after)) await writeKeyValue(db, MIDDLEWARE_OFF_KEY, JSON.stringify(after))
        off = after
        return !same(before, after)
      }),
    )

  const loadedNow = () => options.generation().loaded

  const holds = () => {
    const { dir } = options.generation()
    return middlewareModulePaths(dir ?? options.componentsDir).length > 0
  }

  return {
    /** Whether the site has any middleware module, loaded or not. */
    holds,
    /** Whether `CROMBOLO_COMPONENT_MIDDLEWARE` lets any run. */
    on,
    /** Whether the config lists `componentMiddleware()` in any stage. */
    listed: isListed,
    /** What is turned off, as last read. */
    off: () => off,
    load,
    loaded: loadedNow,
    /** What runs now where the entry is listed; it throws rather than pass one over that is not loaded. */
    serving(): MiddlewareSet {
      if (!isListed || !on) return NOTHING
      const { hash, loaded } = options.generation()
      if (!loaded) {
        if (!holds()) return NOTHING
        throw new MiddlewareError(
          'componentMiddleware()',
          `The middleware in components/${MIDDLEWARE_DIR}/ could not be loaded, so nothing is answered without it.`,
        )
      }
      if (kept?.loaded === loaded && kept.off === off) return kept.set
      const set = middlewareSet(chain, loaded, offNow(loaded), hash ?? '')
      kept = { loaded, off, set }
      return set
    },
    /** Those of these turned off. */
    offAmong: offNow,
    /** Follows a rename to what it is called now, once a change to the files is served. */
    async follow(): Promise<void> {
      await load()
      const loaded = loadedNow()
      if (loaded && off.length > 0 && !same(off, followed(off, loaded)))
        await change((records) => followed(records, loaded))
    },
    /** Turns one off or on, here at once and on every other node; false where it already was. */
    async turn(one: LoadedMiddleware, to: 'on' | 'off'): Promise<boolean> {
      const loaded = loadedNow() ?? [one]
      const changed = await change((records) => {
        const now = followed(records, loaded)
        const others = now.filter(({ name }) => name !== one.middleware.name)
        if (to === 'on') return others
        return others.length < now.length
          ? now
          : [...now, { name: one.middleware.name, file: one.file, exported: one.exported }]
      })
      // A kind every release knows: an older node only looks at its components again.
      if (changed)
        await appendCacheInstruction(db, {
          kind: 'components',
          payload: { middleware: true },
          by: options.nodeId,
        })
      return changed
    },
  }
}
export type SiteMiddleware = ReturnType<typeof createSiteMiddleware>

const sourcesOf = (matcher: Matcher | Matcher[] | undefined): string[] =>
  matcher === undefined
    ? []
    : (Array.isArray(matcher) ? matcher : [matcher]).map((one) =>
        typeof one === 'string' ? one : one.source,
      )

/** Why a file's middleware does not run: its stage has no entry, it is turned off, or all are. */
export type NotRun = 'stage' | 'off' | 'all-off'

/** One middleware as it is listed. */
export interface ListedMiddleware {
  name: string
  stage: MiddlewareStage
  /** The paths it runs for; empty for every page. */
  matcher: string[]
  order: number | null
  from: { kind: 'site'; module: string; exported: string } | { kind: 'config' }
  /** False only where it was turned off by itself. */
  on: boolean
  notRun: NotRun | null
  /** In a workspace, one off live, which it may turn on for itself (story 771). */
  offInMain?: true
}

/** Every middleware the site has, by stage and in the order they run. */
export function listedMiddleware(
  chain: AnyChain | undefined,
  loaded: readonly LoadedMiddleware[],
  options: {
    off: ReadonlySet<LoadedMiddleware>
    on: boolean
    offInMain?: ReadonlySet<LoadedMiddleware>
  },
): ListedMiddleware[] {
  return MIDDLEWARE_STAGES.flatMap((stage) => {
    const entry = listsComponents(chain, stage)
    const files = loaded
      .filter(({ middleware }) => middleware.stage === stage)
      .map((one): ListedMiddleware => {
        const { middleware, file, exported } = one
        const off = options.off.has(one)
        return {
          name: middleware.name,
          stage,
          matcher: sourcesOf(middleware.matcher),
          order: middleware.order ?? null,
          from: { kind: 'site', module: file.slice(PREFIX.length), exported },
          on: !off,
          notRun: !entry ? 'stage' : !options.on ? 'all-off' : off ? 'off' : null,
          ...(options.offInMain?.has(one) ? { offInMain: true as const } : {}),
        }
      })
    const own = (chain?.[stage] ?? []).flatMap((one, index): ListedMiddleware[] => {
      if (isComponentMiddleware(one)) return files
      const matcher = typeof one === 'function' ? undefined : (one as Middleware & object)
      return [
        {
          name: middlewareName(one, index, stage),
          stage,
          matcher: sourcesOf((matcher as { matcher?: Matcher | Matcher[] } | undefined)?.matcher),
          order: null,
          from: { kind: 'config' },
          on: true,
          notRun: null,
        },
      ]
    })
    return entry ? own : [...own, ...files]
  })
}

/** Why the files of a stage are not run, for the command line's check. */
export function notRunWords(
  chain: AnyChain | undefined,
  loaded: readonly LoadedMiddleware[],
  on: boolean,
): string[] {
  if (loaded.length > 0 && !on)
    return ['No middleware in components/middleware/ is run: CROMBOLO_COMPONENT_MIDDLEWARE is off.']
  return MIDDLEWARE_STAGES.flatMap((stage) => {
    const files = loaded.filter(({ middleware }) => middleware.stage === stage)
    if (files.length === 0 || listsComponents(chain, stage)) return []
    const names = files.map(({ file, middleware }) => `"${middleware.name}" (${file})`).join(', ')
    return [
      `${names} ${files.length === 1 ? 'is' : 'are'} not run: crombolo.config.ts does not list componentMiddleware() in middleware.${stage}.`,
    ]
  })
}

/** A module that lists a file's middleware, with those in it. */
export interface MiddlewareModule {
  /** Its path under `components/middleware/`. */
  path: string
  folder: string
  name: string
  middleware: ListedMiddleware[]
}

export const middlewareModulesOf = (
  paths: readonly string[],
  all: readonly ListedMiddleware[],
): MiddlewareModule[] =>
  paths.map((path) => ({
    path,
    folder: path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '',
    name: path.split('/').pop() as string,
    middleware: all.filter(({ from }) => from.kind === 'site' && from.module === path),
  }))

/** The new numbers that put a stage's middleware in this order: two swapped, or all counted again. */
export function numbersFor(
  now: readonly LoadedMiddleware[],
  wanted: readonly LoadedMiddleware[],
): Map<LoadedMiddleware, number> {
  const orderOf = (one: LoadedMiddleware, numbers: Map<LoadedMiddleware, number>) => ({
    name: one.middleware.name,
    order: numbers.get(one) ?? one.middleware.order,
  })
  const gives = (numbers: Map<LoadedMiddleware, number>) =>
    [...now]
      .sort((a, b) => byOrder(orderOf(a, numbers), orderOf(b, numbers)))
      .every((one, n) => one === wanted[n])
  const [one, other] = now.filter((each, n) => each !== wanted[n])
  if (!one || !other) return new Map()
  const [first, second] = [one.middleware.order, other.middleware.order]
  if (first !== undefined && second !== undefined) {
    const swapped = new Map([
      [one, second],
      [other, first],
    ])
    if (gives(swapped)) return swapped
  }
  return new Map(
    wanted.flatMap((each, n) =>
      each.middleware.order === (n + 1) * 10 ? [] : [[each, (n + 1) * 10] as const],
    ),
  )
}

/** The files that move one up or down in its stage, by path under `components/`, or why not. */
export function moveInFiles(
  read: (key: string) => string | undefined,
  loaded: readonly LoadedMiddleware[],
  name: string,
  direction: 'up' | 'down',
):
  | { changes: Map<string, { before: string; after: string }>; wanted: string[] }
  | { problem: string } {
  const moved = loaded.find(({ middleware }) => middleware.name === name)
  if (!moved) return { problem: `There is no middleware named "${name}" to move.` }
  const stage = loaded.filter(({ middleware }) => middleware.stage === moved.middleware.stage)
  const from = stage.indexOf(moved)
  const to = direction === 'up' ? from - 1 : from + 1
  const beside = stage[to]
  if (!beside) return { problem: `"${name}" is already ${direction === 'up' ? 'first' : 'last'}.` }
  const wanted = [...stage]
  wanted[from] = beside
  wanted[to] = moved
  const changes = new Map<string, { before: string; after: string }>()
  for (const [one, order] of numbersFor(stage, wanted)) {
    const key = one.file.replace(/^components\//, '')
    const before = changes.get(key)?.before ?? read(key)
    if (before === undefined) return { problem: `${one.file} is no longer there.` }
    const after = withOrder(changes.get(key)?.after ?? before, one.exported, order)
    if (after === undefined) return { problem: cannotMove(one) }
    changes.set(key, { before, after })
  }
  return { changes, wanted: wanted.map(({ middleware }) => middleware.name) }
}

export const cannotMove = ({ file, middleware }: LoadedMiddleware): string =>
  `The order of "${middleware.name}" is worked out in ${file}: change it there.`

const MADE = { request: 'defineRequestMiddleware', page: 'definePageMiddleware' } as const

/** `oldShop` as a name: "Old shop". */
const nameFrom = (path: string): string => {
  const words = (path.split('/').pop() as string)
    .replace(/\.[jt]sx?$/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[-_]+/g, ' ')
    .trim()
    .toLowerCase()
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`
}

/** What a new middleware module starts as, from the back office and the command line alike. */
export function middlewareScaffold(
  path = 'newMiddleware',
  stage: MiddlewareStage = 'request',
): string {
  const named = (path.split('/').pop() as string)
    .replace(/\.[jt]sx?$/, '')
    .replace(/[-_]+(.)?/g, (_, next: string | undefined) => next?.toUpperCase() ?? '')
  const exported = /^[A-Za-z]/.test(named) && !RESERVED.has(named) ? named : `middleware${named}`
  const made = stage === 'route' ? 'defineMiddleware' : MADE[stage]
  return `import { ${made} } from '@crombolo/crombolo/middleware'

export const ${exported} = ${made}(
  { name: '${nameFrom(path) || 'Middleware'}'${stage === 'route' ? `, stage: 'route'` : ''} },
  async (_request, next) => {
    const response = await next()
    return response
  },
)
`
}

/** Names a module could have that an export may not. */
const RESERVED = new Set(
  'default dispose new delete class function return import export if else for while do switch case break continue var let const this null true false void typeof in of with yield await enum try catch finally throw super extends static'.split(
    ' ',
  ),
)
