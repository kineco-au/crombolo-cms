/** A package registry on this machine, for tests of what a site installs: it can be without a package, or slow to give one. */
import { writeNpmTarball } from '../../packages/server/src/tar.ts'

export interface TestRegistry {
  /** The site files that send `bun install` here, and past whatever this machine has kept. */
  bunfig: string
  /** A package nobody has asked for before, with the texts a site that depends on it has. */
  package(): { name: string; json: string; lock: string }
  /** Takes it out of the registry, or puts it back. */
  gone(name: string, gone?: boolean): void
  /** How often a package's file was asked for. */
  asked(name: string): number
  /** Answers nothing until what it returns is called. */
  hold(): () => void
  stop(): Promise<void>
}

export function testRegistry(): TestRegistry {
  const files = new Map<string, Uint8Array>()
  const missing = new Set<string>()
  const asks = new Map<string, number>()
  let held: Promise<void> | undefined
  const server: Bun.Server<undefined> = Bun.serve({
    port: 0,
    idleTimeout: 0,
    async fetch(request): Promise<Response> {
      const [, name = '', file] = new URL(request.url).pathname.split('/')
      asks.set(name, (asks.get(name) ?? 0) + 1)
      await held
      const bytes = files.get(name)
      if (bytes && !missing.has(name) && !file) return Response.json(manifest(name))
      return bytes && !missing.has(name)
        ? new Response(bytes as Uint8Array<ArrayBuffer>)
        : new Response('Not found', { status: 404 })
    },
  })
  const origin: string = `http://127.0.0.1:${server.port}`
  const manifest = (name: string): object => ({
    name,
    'dist-tags': { latest: '1.0.0' },
    versions: {
      '1.0.0': {
        name,
        version: '1.0.0',
        dist: { tarball: `${origin}/${name}/-/${name}-1.0.0.tgz` },
      },
    },
  })
  return {
    bunfig: `[install]\nregistry = "${origin}/"\n\n[install.cache]\ndisable = true\n`,
    package() {
      const name = `word-${crypto.randomUUID().slice(0, 8)}`
      const bytes = writeNpmTarball([
        {
          path: 'package.json',
          bytes: new TextEncoder().encode(JSON.stringify({ name, version: '1.0.0' })),
        },
      ])
      files.set(name, bytes)
      const integrity = `sha512-${new Bun.CryptoHasher('sha512').update(bytes).digest('base64')}`
      const dependencies = { [name]: '1.0.0' }
      return {
        name,
        json: `${JSON.stringify({ name: 'site', dependencies })}\n`,
        lock: `${JSON.stringify({
          lockfileVersion: 1,
          workspaces: { '': { name: 'site', dependencies } },
          packages: {
            [name]: [`${name}@1.0.0`, `${origin}/${name}/-/${name}-1.0.0.tgz`, {}, integrity],
          },
        })}\n`,
      }
    },
    gone(name, gone = true) {
      if (gone) missing.add(name)
      else missing.delete(name)
    },
    asked: (name) => asks.get(name) ?? 0,
    hold() {
      let open = () => {}
      held = new Promise((resolve) => {
        open = resolve
      })
      return () => {
        held = undefined
        open()
      }
    },
    stop: () => server.stop(true),
  }
}
