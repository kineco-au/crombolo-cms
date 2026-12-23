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

/** The text of a module that exports them, in this process alone. */
export function routesModule(routes: Routes): string {
  const id = crypto.randomUUID()
  held.set(id, routes)
  const lines = routes.map((_, n) => `export const route${n} = held[${n}]\n`)
  return `const held = (globalThis as any)['${KEY}'].get('${id}')\n${lines.join('')}`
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
