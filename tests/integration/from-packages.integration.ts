/**
 * Story 536: every demo template made the way somebody does, from the packages a release
 * would publish. Every @crombolo package is packed as `release:publish` packs it and
 * served from a registry this test runs, beside npm for everything else. Then, as the
 * README's getting started says: the CLI installed globally, and for each demo template
 * `crombolo init`, `crombolo install` and `crombolo start` in a folder of its own.
 *
 * What it guards is what only shows from npm: a global CLI beside a site's own copy (533),
 * `install` taking what `init` writes (534), and a template's extensions installed in roots
 * of their own (535).
 *
 * Named `*.integration.ts`, so `bun test` does not collect it. It needs the network for
 * the packages that are not crombolo's, and the generated types and built back office a
 * release packs.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dir, '..', '..')
const PACKED = join(ROOT, 'output', 'packages')
const NPM = 'https://registry.npmjs.org'

/** The demo templates `init` offers, each made as a user makes it. */
const DEMOS = [
  'demo/harbourstone',
  'demo/harbourstone-next',
  'demo/harbourstone-spa',
  'demo/plain-signal',
  'demo/crombolo',
]
/** The ones whose pages a front end of their own renders, so the CMS serves their content. */
const HEADLESS = new Set(['demo/harbourstone-next', 'demo/harbourstone-spa'])

interface Run {
  code: number
  out: string
}

interface Serving {
  url: string
  output: () => string
  stop(): Promise<void>
}

const tarballManifest = (file: string): { name: string; version: string } => {
  const read = Bun.spawnSync(['tar', '-xzOf', file, 'package/package.json'])
  return JSON.parse(read.stdout.toString())
}

/**
 * A registry of the packed @crombolo packages, which passes every other request to npm. Its
 * own packuments name only the packed version, so nothing of crombolo comes from npm.
 */
function registry(): { url: string; stop(): void } {
  const packed = new Map<string, { version: string; file: string; manifest: object }>()
  for (const file of readdirSync(PACKED).filter((name) => name.endsWith('.tgz'))) {
    const path = join(PACKED, file)
    const manifest = tarballManifest(path)
    packed.set(manifest.name, { version: manifest.version, file: path, manifest })
  }
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url)
      const path = decodeURIComponent(url.pathname.slice(1))
      if (path.startsWith('-/')) {
        const found = [...packed.values()].find((p) => p.file.endsWith(path.slice(2)))
        return found ? new Response(Bun.file(found.file)) : new Response(null, { status: 404 })
      }
      const own = packed.get(path)
      if (own) {
        const bytes = readFileSync(own.file)
        return Response.json({
          name: path,
          'dist-tags': { latest: own.version },
          versions: {
            [own.version]: {
              ...own.manifest,
              dist: {
                tarball: `${url.origin}/-/${own.file.split('/').pop()}`,
                integrity: `sha512-${createHash('sha512').update(bytes).digest('base64')}`,
                shasum: createHash('sha1').update(bytes).digest('hex'),
              },
            },
          },
        })
      }
      if (path.startsWith('@crombolo/')) return new Response(null, { status: 404 })
      const upstream = await fetch(`${NPM}${url.pathname}${url.search}`, {
        headers: { accept: request.headers.get('accept') ?? 'application/json' },
      })
      return new Response(upstream.body, {
        status: upstream.status,
        headers: { 'content-type': upstream.headers.get('content-type') ?? 'application/json' },
      })
    },
  })
  return { url: `http://localhost:${server.port}`, stop: () => server.stop(true) }
}

describe('every demo template, from packed packages (story 536)', () => {
  let work: string
  let served: { url: string; stop(): void }
  const running: Serving[] = []

  /** What a user's shell has after installing Bun and the CLI: nothing of this repository. */
  const environment = (): Record<string, string> => {
    const env: Record<string, string> = {}
    for (const [key, value] of Object.entries(process.env))
      if (value !== undefined && !key.startsWith('CROMBOLO_') && !key.startsWith('BUN_'))
        env[key] = value
    return {
      ...env,
      BUN_INSTALL: join(work, 'bun'),
      BUN_INSTALL_CACHE_DIR: join(work, 'cache'),
      BUN_CONFIG_REGISTRY: served.url,
      NPM_CONFIG_REGISTRY: served.url,
      CROMBOLO_NPM_REGISTRY: served.url,
      CROMBOLO_ADMIN_PASSWORD: 'test-password',
      PATH: `${join(work, 'bun', 'bin')}:${process.env.PATH}`,
    }
  }

  async function run(cwd: string, command: string[], timeout = 300_000): Promise<Run> {
    const proc = Bun.spawn(command, { cwd, env: environment(), stdout: 'pipe', stderr: 'pipe' })
    const timer = setTimeout(() => proc.kill(), timeout)
    try {
      const [out, err] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
      ])
      return { code: await proc.exited, out: `${out}${err}` }
    } finally {
      clearTimeout(timer)
    }
  }

  /** The globally installed CLI, as a user's shell finds it. */
  const crombolo = (cwd: string, ...args: string[]) =>
    run(cwd, [join(work, 'bun', 'bin', 'crombolo'), ...args])

  async function serve(cwd: string, args: string[]): Promise<Serving> {
    const proc = Bun.spawn([join(work, 'bun', 'bin', 'crombolo'), ...args], {
      cwd,
      env: { ...environment(), PORT: '0' },
      stdout: 'pipe',
      stderr: 'pipe',
    })
    let output = ''
    const decoder = new TextDecoder()
    const timer = setTimeout(() => proc.kill(), 180_000)
    const reader = (async () => {
      for await (const chunk of proc.stdout as ReadableStream<Uint8Array>)
        output += decoder.decode(chunk)
    })()
    const errors = (async () => {
      for await (const chunk of proc.stderr as ReadableStream<Uint8Array>)
        output += decoder.decode(chunk)
    })()
    while (!output.includes('└─') && proc.exitCode === null) await Bun.sleep(250)
    clearTimeout(timer)
    const url = /site\s+(http:\/\/\S+)/.exec(output)?.[1] ?? ''
    if (!url) {
      proc.kill()
      await Promise.all([proc.exited, reader, errors])
      throw new Error(`${cwd} did not start:\n${output}`)
    }
    const server: Serving = {
      url,
      output: () => output,
      async stop() {
        proc.kill()
        await proc.exited
        running.splice(running.indexOf(server), 1)
      },
    }
    running.push(server)
    return server
  }

  beforeAll(async () => {
    // Outside this repository, as a user's folder is: inside it, the global CLI would find
    // the repository's own and hand its commands to that (story 533).
    work = mkdtempSync(join(tmpdir(), 'crombolo-from-packages-'))
    const pack = Bun.spawnSync(
      ['bun', 'run', 'scripts/publish-packages.ts', '--dry-run', '--pack-all'],
      { cwd: ROOT, stdout: 'pipe', stderr: 'pipe' },
    )
    if (pack.exitCode !== 0)
      throw new Error(`Packing failed:\n${pack.stdout.toString()}${pack.stderr.toString()}`)
    served = registry()
    const global = await run(work, ['bun', 'add', '-g', '@crombolo/cli'])
    if (global.code !== 0) throw new Error(`The CLI did not install:\n${global.out}`)
  }, 900_000)

  afterAll(async () => {
    for (const server of [...running]) await server.stop()
    served?.stop()
    if (work) rmSync(work, { recursive: true, force: true })
  })

  test('the CLI installs globally and runs from anywhere', async () => {
    const version = await crombolo(work, '--version')
    expect(version.code, version.out).toBe(0)
    const own = JSON.parse(readFileSync(join(ROOT, 'packages/cli/package.json'), 'utf8')).version
    expect(version.out).toContain(`@crombolo/cli/${own}`)
  })

  test.each(DEMOS)(
    '%s is made, installed and started with the CLI alone',
    async (template) => {
      const dir = join(work, template.replace('/', '-'))
      mkdirSync(dir)
      const made = await crombolo(dir, 'init', '--name', 'Demo', '--template', template)
      expect(made.code, made.out).toBe(0)
      const installed = await crombolo(dir, 'install')
      expect(installed.code, installed.out).toBe(0)
      // A plain start, as the README says: a new site's content comes in on its own (537).
      const server = await serve(dir, ['start'])
      try {
        // Let the boot's background work settle, so what it logs is in the output.
        await Bun.sleep(3_000)
        if (HEADLESS.has(template)) {
          const content = await fetch(new URL('/umbraco/delivery/api/v2/content', server.url))
          expect(content.status, server.output()).toBe(200)
          expect(((await content.json()) as { total: number }).total).toBeGreaterThan(0)
        } else {
          // The home page, and every page of the site it links to.
          const home = await fetch(server.url)
          expect(home.status, server.output()).toBe(200)
          const links = [...(await home.text()).matchAll(/href="(\/[^"#?]*)"/g)]
            .map((match) => match[1] as string)
            .filter((path) => !/^\/(crombolo|media|umbraco)\/|\.\w+$/.test(path))
          const pages = [...new Set(links)].map((path) => new URL(path, server.url).href)
          expect(pages.length, server.output()).toBeGreaterThan(1)
          for (const page of pages) expect([page, (await fetch(page)).status]).toEqual([page, 200])
        }
        const errors = server
          .output()
          .split('\n')
          .filter((line) => / ERR /.test(line))
        expect(errors).toEqual([])
        if (existsSync(join(dir, 'extensions'))) {
          const record = JSON.parse(readFileSync(join(dir, 'crombolo.extensions.json'), 'utf8'))
          expect(Object.keys(record).sort()).toEqual(readdirSync(join(dir, 'extensions')).sort())
        }
      } finally {
        await server.stop()
      }
    },
    900_000,
  )
})
