/**
 * For a site's own tests (story 728): `intercept`, which runs a server action as anywhere but
 * the live site would, on the site in the folder the tests run in. docs/testing.md, "Testing a
 * site's own actions".
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  type InterceptedRun,
  type InterceptOptions,
  loadSiteConfig,
  type ScratchStore,
  type ServerHandle,
  siteToTry,
  type TriedAction,
} from '@crombolo/server'

export type { InterceptedRun, InterceptOptions, ScratchStore }

const sites = new Map<string, Promise<ServerHandle>>()

function siteHere(): Promise<ServerHandle> {
  const dir = process.cwd()
  if (!existsSync(join(dir, 'crombolo.config.ts')))
    throw new Error("intercept() runs in a site's folder, and there is no crombolo.config.ts here.")
  const site = sites.get(dir) ?? loadSiteConfig(dir).then(siteToTry)
  sites.set(dir, site)
  return site
}

/**
 * Runs an action as anywhere but the live site would, and answers its result, what was
 * intercepted and the scratch store it used: give that as `scratch` for the next step to run
 * against it, and `member` to be signed in as one of its members or the site's. Everything
 * wrapped in `interceptable` is intercepted, and nothing written through `site()` is stored.
 */
export async function intercept<A extends TriedAction>(
  action: A,
  form: FormData | Record<string, string> = {},
  options: InterceptOptions = {},
): Promise<InterceptedRun<Awaited<ReturnType<A>>>> {
  const site = await siteHere()
  let data = form as FormData
  if (!(form instanceof FormData)) {
    data = new FormData()
    for (const [name, value] of Object.entries(form)) data.append(name, value)
  }
  const run = await site.intercept(action.name || 'tested', action, data, options)
  return run as InterceptedRun<Awaited<ReturnType<A>>>
}

if (typeof document !== 'undefined')
  throw new Error(
    "@crombolo/crombolo/testing only runs on the server; a 'use client' component cannot import it.",
  )
