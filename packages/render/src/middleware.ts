/**
 * A generation's middleware (story 770): the modules under `components/middleware/`, loaded from
 * the same snapshot as the views. docs/rendering.md, "Middleware".
 */
import { existsSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  type DefinedMiddleware,
  isDefinedMiddleware,
  MIDDLEWARE_DIR,
  MIDDLEWARE_STAGES,
} from '@crombolo/common'
import { DISPOSE_EXPORT, isActionName, modulesIn, startedAtTopLevel } from './actions.ts'

/** One middleware of the site's own. */
export interface LoadedMiddleware {
  /** Its file: `components/middleware/oldShop.ts`. */
  file: string
  /** The name it is exported by. */
  exported: string
  middleware: DefinedMiddleware
}

export interface GenerationMiddleware {
  /** In the order they run, a stage at a time. */
  middleware: readonly LoadedMiddleware[]
  /** What stops them being run: each names its file. */
  problems: string[]
  /** Something started at a module's top level, with its file and line. */
  warnings: string[]
  /** Calls each module's `dispose()`; an error in one is handed to `log` and stops nothing else. */
  dispose(log: (message: string) => void): Promise<void>
}

const NOT_MIDDLEWARE = `Every export of a module in components/${MIDDLEWARE_DIR}/ is made with defineRequestMiddleware(), definePageMiddleware() or defineMiddleware(). Move anything else to components/shared/, and change what imports it.`

/** What is wrong with a matcher, in words. */
function matcherProblem(matcher: unknown): string | undefined {
  const list = Array.isArray(matcher) ? matcher : [matcher]
  for (const entry of list) {
    const source = typeof entry === 'string' ? entry : entry?.source
    if (typeof source !== 'string')
      return 'its matcher is a path such as "/shop/:path*", or { source, has, missing }'
    if (!source.startsWith('/')) return `its matcher "${source}" does not start with /`
    try {
      new URLPattern({ pathname: source })
    } catch {
      return `its matcher "${source}" is not a path pattern`
    }
    if (typeof entry === 'string') continue
    for (const condition of [entry.has ?? [], entry.missing ?? []].flat()) {
      if (
        !['header', 'cookie', 'query'].includes(condition?.type) ||
        typeof condition.key !== 'string'
      )
        return `a condition of its matcher "${source}" needs a type of header, cookie or query, and a key`
      try {
        new RegExp(condition.value ?? '')
      } catch {
        return `"${condition.value}" in its matcher "${source}" is not a regular expression`
      }
    }
  }
  return undefined
}

/** What stops one running, in words. */
function middlewareProblem({
  name,
  stage,
  matcher,
  order,
  handle,
}: DefinedMiddleware): string | undefined {
  if (typeof name !== 'string' || name.trim() === '') return 'it has no name'
  if (!MIDDLEWARE_STAGES.includes(stage))
    return `its stage is ${JSON.stringify(stage) ?? 'missing'}: it is ${MIDDLEWARE_STAGES.slice(0, -1).join(', ')} or ${MIDDLEWARE_STAGES.at(-1)}`
  if (order !== undefined && !Number.isFinite(order)) return 'its order is not a number'
  if (typeof handle !== 'function') return 'it has no function to run'
  return matcher === undefined ? undefined : matcherProblem(matcher)
}

/** Lowest `order` first, one without a number after those with one, then by name. */
export function byOrder(
  a: Pick<DefinedMiddleware, 'order' | 'name'>,
  b: Pick<DefinedMiddleware, 'order' | 'name'>,
): number {
  const [first, second] = [a.order ?? Number.POSITIVE_INFINITY, b.order ?? Number.POSITIVE_INFINITY]
  if (first !== second) return first < second ? -1 : 1
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0
}

/** The middleware under `<dir>/middleware/`: each named export of each module is one. */
export async function loadMiddleware(dir: string): Promise<GenerationMiddleware> {
  const root = join(dir, MIDDLEWARE_DIR)
  const found: LoadedMiddleware[] = []
  const problems: string[] = []
  const warnings: string[] = []
  const disposers: Array<{ file: string; dispose: () => unknown }> = []

  for (const path of existsSync(root) ? modulesIn(root) : []) {
    const inside = relative(root, path).split(sep).join('/')
    const file = `components/${MIDDLEWARE_DIR}/${inside}`
    const bad = inside
      .replace(/\.[jt]sx?$/, '')
      .split('/')
      .find((part) => !isActionName(part))
    if (bad !== undefined) {
      problems.push(`${file}: "${bad}" may hold only letters, digits, - and _.`)
      continue
    }
    for (const started of startedAtTopLevel(readFileSync(path, 'utf8')))
      warnings.push(
        `${file}:${started.line} starts ${started.what} when it loads. A middleware module is loaded again with every change to the components, so this runs again each time; start it inside the middleware, or stop it in dispose().`,
      )
    let exports: Record<string, unknown>
    try {
      exports = (await import(pathToFileURL(path).href)) as Record<string, unknown>
    } catch (error) {
      problems.push(`${file} did not load: ${(error as Error)?.message?.trim() ?? String(error)}`)
      continue
    }
    for (const [exported, value] of Object.entries(exports)) {
      if (exported === DISPOSE_EXPORT) {
        if (typeof value === 'function') disposers.push({ file, dispose: value as () => unknown })
        else problems.push(`${file}: dispose is not a function.`)
      } else if (exported === 'default') {
        problems.push(
          isDefinedMiddleware(value)
            ? `${file}: a middleware is exported by name, as \`export const <name> = defineRequestMiddleware(…)\`, not as the default.`
            : `${file}: it has a default export, which is not a middleware. ${NOT_MIDDLEWARE}`,
        )
      } else if (!isDefinedMiddleware(value)) {
        problems.push(`${file}: "${exported}" is not a middleware. ${NOT_MIDDLEWARE}`)
      } else {
        const problem = middlewareProblem(value)
        if (problem) problems.push(`${file}: "${exported}" cannot run: ${problem}.`)
        else found.push({ file, exported, middleware: value })
      }
    }
  }

  const named = new Map<string, LoadedMiddleware>()
  for (const one of found) {
    const { name } = one.middleware
    const other = named.get(name)
    if (!other) named.set(name, one)
    else
      problems.push(
        other.file === one.file
          ? `${one.file}: "${other.exported}" and "${one.exported}" are both named "${name}". Give one another name.`
          : `${one.file} and ${other.file} both name a middleware "${name}". Give one another name.`,
      )
  }

  return {
    middleware: MIDDLEWARE_STAGES.flatMap((stage) =>
      found
        .filter(({ middleware }) => middleware.stage === stage)
        .sort((a, b) => byOrder(a.middleware, b.middleware)),
    ),
    problems,
    warnings,
    async dispose(log) {
      for (const { file, dispose } of disposers) {
        try {
          await dispose()
        } catch (error) {
          log(`${file}: dispose() failed: ${(error as Error)?.message ?? String(error)}`)
        }
      }
    },
  }
}
