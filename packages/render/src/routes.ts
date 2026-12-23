/**
 * A generation's routes (story 767): the modules under `components/routes/`, loaded from the
 * same snapshot as the views. docs/rendering.md, "Route handlers".
 */
import { existsSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isSiteRoute, ROUTES_DIR, type SiteRoute } from '@crombolo/common'
import { DISPOSE_EXPORT, isActionName, modulesIn, startedAtTopLevel } from './actions.ts'

/** One route of the site's own. */
export interface LoadedRoute {
  /** Its file: `components/routes/records.ts`. */
  file: string
  /** The name it is exported by. */
  name: string
  route: SiteRoute
}

export interface GenerationRoutes {
  routes: readonly LoadedRoute[]
  /** What stops them being served: each names its file. */
  problems: string[]
  /** Something started at a module's top level, with its file and line. */
  warnings: string[]
  /** Calls each module's `dispose()`; an error in one is handed to `log` and stops nothing else. */
  dispose(log: (message: string) => void): Promise<void>
}

const NOT_A_ROUTE = `Every export of a module in components/${ROUTES_DIR}/ is a route made with route(). Move anything else to components/shared/, and change what imports it.`

/** The routes under `<dir>/routes/`: each named export of each module is one. */
export async function loadRoutes(dir: string): Promise<GenerationRoutes> {
  const root = join(dir, ROUTES_DIR)
  const routes: LoadedRoute[] = []
  const problems: string[] = []
  const warnings: string[] = []
  const disposers: Array<{ file: string; dispose: () => unknown }> = []

  for (const path of existsSync(root) ? modulesIn(root) : []) {
    const inside = relative(root, path).split(sep).join('/')
    const file = `components/${ROUTES_DIR}/${inside}`
    const bad = inside
      .replace(/\.[jt]sx?$/, '')
      .split('/')
      .find((part) => !isActionName(part))
    if (bad !== undefined) {
      problems.push(`${file}: "${bad}" may hold only letters, digits, - and _.`)
      continue
    }
    for (const found of startedAtTopLevel(readFileSync(path, 'utf8')))
      warnings.push(
        `${file}:${found.line} starts ${found.what} when it loads. A route module is loaded again with every change to the components, so this runs again each time; start it inside the handler, or stop it in dispose().`,
      )
    let exports: Record<string, unknown>
    try {
      exports = (await import(pathToFileURL(path).href)) as Record<string, unknown>
    } catch (error) {
      problems.push(`${file} did not load: ${(error as Error).message.trim()}`)
      continue
    }
    for (const [name, value] of Object.entries(exports)) {
      if (name === DISPOSE_EXPORT) {
        if (typeof value === 'function') disposers.push({ file, dispose: value as () => unknown })
        else problems.push(`${file}: dispose is not a function.`)
      } else if (name === 'default') {
        problems.push(
          isSiteRoute(value)
            ? `${file}: a route is exported by name, as \`export const <name> = route(…)\`, not as the default.`
            : `${file}: it has a default export, which is not a route. ${NOT_A_ROUTE}`,
        )
      } else if (!isSiteRoute(value)) {
        problems.push(`${file}: "${name}" is not a route. ${NOT_A_ROUTE}`)
      } else if (value.options.audience === 'backoffice') {
        problems.push(
          `${file}: "${name}" is for the back office (audience: 'backoffice'), which only an extension's route can be.`,
        )
      } else routes.push({ file, name, route: value })
    }
  }

  return {
    routes,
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
