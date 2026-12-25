/**
 * Story 824: a site whose extensions its host installs, and the registry it finds them in;
 * host-installs.browser.ts. The host does what was last posted to its switch.
 */
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { createServer, loadConfig } from '@crombolo/server'
import { fakeHost } from '../support/extension-host.ts'
import {
  hostConfig,
  hostSite,
  movesFiles,
  registryStub,
  shopPackage,
} from '../support/host-site.ts'
import { BROWSER_ADMIN } from './fixtures.ts'

export async function serveHostSite(port: number, switchPort: number) {
  const registry = registryStub()
  registry.publish(shopPackage({ version: '1.0.0' }))
  const root = hostSite()
  const host = fakeHost()
  const moves = () => movesFiles(host, registry.url, root)
  const MODES: Record<string, () => void> = {
    working() {
      moves()
      host.answers = () => ({ ok: true })
      host.stands = () => ({ state: 'working', message: 'Copying files to 3 servers' })
    },
    silent() {
      host.stands = () => {
        throw new Error('no answer')
      }
    },
    failing() {
      host.does = undefined
      host.answers = () => ({ ok: true })
      host.stands = () => ({ state: 'failed', reasons: ['Server 2 has <b>no</b> space left.'] })
    },
    done() {
      moves()
      host.answers = () => ({ ok: true })
      host.stands = () => ({ state: 'done' })
    },
  }
  const switching = Bun.serve({
    port: switchPort,
    fetch(request) {
      const mode = MODES[new URL(request.url).pathname.slice(1)]
      mode?.()
      return new Response(null, { status: mode ? 204 : 404 })
    },
  })
  const site = await createServer(
    loadConfig(
      {
        ...hostConfig(root, registry.url, host),
        port,
        siteName: 'Hosted',
        mediaDir: join(root, 'media'),
        adminLogin: BROWSER_ADMIN.login,
        adminPassword: BROWSER_ADMIN.password,
        development: true,
        immutableAssets: true,
        secureCookies: false,
      },
      root,
    ),
    { hostTimes: { pollMs: 200, idleMs: 500, callMs: 1000, silentMs: 2000 } },
  )
  Bun.serve(site.serveOptions)
  return {
    root,
    async close() {
      await site.close()
      switching.stop(true)
      registry.stop()
      rmSync(root, { recursive: true, force: true })
    },
  }
}
