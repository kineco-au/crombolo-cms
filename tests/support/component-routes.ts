/** Routes a test makes, served as a site's own are: from a module under `components/routes/`. */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { SiteRoute } from '@crombolo/common'
import type { RequestMember, SiteServices } from '@crombolo/render'
import type { CromboloConfig } from '@crombolo/server'

type Routes = readonly SiteRoute<SiteServices, RequestMember>[]

const KEY = 'crombolo.tests.routes'
const held = new Map<string, Routes>()
Object.assign(globalThis, { [KEY]: held })

/**
 * The text of a module that exports them. Another process, as a workspace's, loads routes with
 * the same addresses, methods and options, whose handlers only say where they can run.
 */
export function routesModule(routes: Routes): string {
  const id = crypto.randomUUID()
  held.set(id, routes)
  const told = routes.map(({ path, options, handlers }) => ({
    path,
    options,
    methods: Object.keys(handlers),
  }))
  const lines = routes.map((_, n) => `export const route${n} = held[${n}]\n`)
  return `const elsewhere = () => { throw new Error('This route runs only in the process of its test.') }
const held = (globalThis as any)['${KEY}']?.get('${id}') ?? ${JSON.stringify(told)}.map(
  ({ path, options, methods }: any) => ({ path, options, handlers: Object.fromEntries(methods.map((method: string) => [method, elsewhere])) }),
)
${lines.join('')}`
}

/** The config of a site that serves them, their module written to `componentsDir`, or one made for it. */
export function componentRoutes(
  routes: Routes,
  componentsDir = mkdtempSync(join(tmpdir(), 'crombolo-routes-')),
): Pick<CromboloConfig, 'componentsDir'> {
  const folder = join(componentsDir, 'routes')
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'made-by-the-test.ts'), routesModule(routes))
  return { componentsDir }
}
