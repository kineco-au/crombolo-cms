/**
 * Tries this commit's release beside an older one still running (story 601), on Postgres:
 * the database is upgraded under the older release's server and renderer, which must go on
 * publishing and serving. docs/packaging-and-upgrades.md, "Tried beside the release before".
 *
 *   bun run release:beside --against newest
 *   bun run release:beside --against previous-minor --check-notes
 *
 * `--version <older>` tries it beside a release named instead, whatever it declares. Needs
 * `CROMBOLO_POSTGRES_URL`, the generated types and the built back office.
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { parseArgs } from 'node:util'
import { DEFAULT_BACKOFFICE_PATH, managementApiPath } from '@crombolo/core'
import {
  BESIDE,
  type Beside,
  besideLine,
  besideVersions,
  notedBeside,
  publishedReleases,
  RELEASE_NOTES,
  SERVER_RESTARTS_SINCE,
  serverRestarts,
} from './beside-versions.ts'
import { administrator, answered, NPM, packAll, packedRegistry } from './packed-registry.ts'
import { declaredCompatibility, UMBRELLA_MANIFEST } from './release-compatibility.ts'

const API = managementApiPath(DEFAULT_BACKOFFICE_PATH)
const PASSWORD = 'release-beside-password'

interface Node {
  name: string
  url: string
  output(): string
  stop(): Promise<void>
}

interface Page {
  values: Array<{ alias: string; culture: string | null; segment: string | null; value: unknown }>
  variants: Array<{ culture: string | null; segment: string | null; name: string }>
  template: { id: string } | null
  documentType: { id: string }
}

/** One release installed as somebody installs it, with a Bun folder and cache of its own. */
class Release {
  readonly #home: string
  readonly site: string

  constructor(
    work: string,
    readonly version: string,
    readonly registry: string,
    readonly database: string,
  ) {
    this.#home = join(work, `bun-${version}`)
    this.site = join(work, `site-${version}`)
    mkdirSync(this.#home, { recursive: true })
    mkdirSync(this.site, { recursive: true })
  }

  environment(extra: Record<string, string> = {}): Record<string, string> {
    const env: Record<string, string> = {}
    for (const [key, value] of Object.entries(process.env))
      if (value !== undefined && !key.startsWith('CROMBOLO_') && !key.startsWith('BUN_'))
        env[key] = value
    return {
      ...env,
      BUN_INSTALL: this.#home,
      BUN_INSTALL_CACHE_DIR: join(this.#home, 'cache'),
      BUN_CONFIG_REGISTRY: this.registry,
      NPM_CONFIG_REGISTRY: this.registry,
      CROMBOLO_NPM_REGISTRY: this.registry,
      PATH: `${join(this.#home, 'bin')}:${process.env.PATH}`,
      NODE_ENV: 'production',
      CROMBOLO_DB: 'postgres',
      CROMBOLO_POSTGRES_URL: this.database,
      // An upgrade backs the database up first; this one is thrown away.
      CROMBOLO_PG_DUMP: 'true',
      CROMBOLO_ADMIN_PASSWORD: PASSWORD,
      CROMBOLO_SECRET_KEY: 'a-secret-key-for-a-database-thrown-away',
      CROMBOLO_LOG_TO_CONSOLE: 'true',
      ...extra,
    }
  }

  async run(command: string[], cwd = this.site): Promise<string> {
    const proc = Bun.spawn(command, {
      cwd,
      env: this.environment(),
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
    })
    const timer = setTimeout(() => proc.kill(), 600_000)
    const [out, err] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ])
    const code = await proc.exited
    clearTimeout(timer)
    if (code !== 0)
      throw new Error(
        `${basename(command[0] as string)} ${command.slice(1).join(' ')} exited with ${code}:\n${out}${err}`,
      )
    return `${out}${err}`
  }

  get #cli() {
    return join(this.#home, 'bin', 'crombolo')
  }
  crombolo = (...args: string[]) => this.run([this.#cli, ...args])

  async installCli(): Promise<void> {
    await this.run(['bun', 'add', '-g', `@crombolo/cli@${this.version}`])
  }

  /** The site's own packages at this version exactly, checked once installed. */
  async installSite(): Promise<void> {
    const file = join(this.site, 'package.json')
    const manifest = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
    for (const field of ['dependencies', 'devDependencies', 'peerDependencies']) {
      const wanted = manifest[field] as Record<string, string> | undefined
      for (const name of Object.keys(wanted ?? {}))
        if (name.startsWith('@crombolo/') && wanted) wanted[name] = this.version
    }
    writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`)
    await this.crombolo('install')
    const installed = JSON.parse(
      readFileSync(join(this.site, 'node_modules/@crombolo/server/package.json'), 'utf8'),
    ) as { version: string }
    if (installed.version !== this.version)
      throw new Error(`${installed.version} was installed, not ${this.version}.`)
  }

  async start(role: 'api' | 'web', ...args: string[]): Promise<Node> {
    const logs = join(this.#home, `logs-${role}-${Date.now()}`)
    const name = `${this.version} ${role === 'api' ? 'server' : 'renderer'}`
    const proc = Bun.spawn([this.#cli, 'start', '--keep-admin', ...args], {
      cwd: this.site,
      env: this.environment({
        CROMBOLO_ROLE: role,
        PORT: '0',
        CROMBOLO_LOGS_DIR: logs,
      }),
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
    })
    let output = ''
    const read = async (stream: ReadableStream<Uint8Array>) => {
      const decoder = new TextDecoder()
      for await (const chunk of stream) output += decoder.decode(chunk)
    }
    const reading = Promise.all([read(proc.stdout), read(proc.stderr)])
    const deadline = Date.now() + 180_000
    while (!output.includes('└─') && proc.exitCode === null && Date.now() < deadline)
      await Bun.sleep(250)
    const url = /(?:site|backoffice)\s+(http:\/\/[^\s/]+)/.exec(output)?.[1]
    const stop = async () => {
      proc.kill()
      await proc.exited
      await reading
    }
    if (!url) {
      await stop()
      throw new Error(`The ${name} did not start:\n${output}`)
    }
    return { name, url, output: () => output, stop }
  }
}

/** A database of its own on the server given, dropped afterwards. */
async function freshDatabase(server: string): Promise<{ url: string; drop(): Promise<void> }> {
  const name = `beside_${crypto.randomUUID().slice(0, 8)}`
  const admin = async (statement: string) => {
    const sql = new Bun.SQL({ url: server, max: 1 })
    try {
      await sql.unsafe(statement)
    } finally {
      await sql.close()
    }
  }
  await admin(`CREATE DATABASE ${name}`)
  const url = new URL(server)
  url.pathname = `/${name}`
  return { url: url.toString(), drop: () => admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`) }
}

/** Waits for a node to serve a page with the words in it. */
async function serves(node: Node, path: string, words: string): Promise<void> {
  const deadline = Date.now() + 60_000
  let last = ''
  while (Date.now() < deadline) {
    const response = await fetch(new URL(path, node.url)).catch(() => undefined)
    const body = (await response?.text()) ?? ''
    if (response?.status === 200 && body.includes(words)) return
    last = response ? `${response.status}` : 'no answer'
    await Bun.sleep(500)
  }
  throw new Error(`The ${node.name} never served "${words}" at ${path}: ${last}.`)
}

/** An editor on one server: pages made, changed and published through its Management API. */
async function editor(node: Node) {
  const call = await administrator(node.url, PASSWORD)
  const json = (method: string, body: unknown, headers: Record<string, string> = {}) => ({
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
  const read = async (key: string) => {
    const response = await answered(await call(`${API}/document/${key}`), 200)
    return { etag: response.headers.get('etag'), page: (await response.json()) as Page }
  }
  const publish = async (key: string) =>
    answered(
      await call(
        `${API}/document/${key}/publish`,
        json('PUT', { publishSchedules: [{ culture: null }] }),
      ),
      200,
    )
  const titled = (page: Page, title: string) => [
    ...page.values
      .filter((v) => v.alias !== 'title')
      .map(({ alias, culture, segment, value }) => ({ alias, culture, segment, value })),
    { alias: 'title', culture: null, segment: null, value: title },
  ]
  return {
    async home(): Promise<string> {
      const response = await answered(await call(`${API}/tree/document/root?skip=0&take=10`), 200)
      const { items } = (await response.json()) as { items: Array<{ id: string }> }
      if (!items[0]) throw new Error(`The ${node.name} has no page.`)
      return items[0].id
    },
    /** A page under `parent`, of its type, published. */
    async add(parent: string, name: string, title: string): Promise<void> {
      const { page } = await read(parent)
      const made = await answered(
        await call(
          `${API}/document`,
          json('POST', {
            documentType: { id: page.documentType.id },
            template: page.template,
            parent: { id: parent },
            values: titled({ ...page, values: [] }, title),
            variants: [{ culture: null, segment: null, name }],
          }),
        ),
        201,
      )
      await publish(made.headers.get('umb-generated-resource') as string)
    },
    async change(key: string, title: string): Promise<void> {
      const { etag, page } = await read(key)
      await answered(
        await call(
          `${API}/document/${key}`,
          json(
            'PUT',
            {
              template: page.template,
              values: titled(page, title),
              variants: page.variants.map(({ culture, segment, name }) => ({
                culture,
                segment,
                name,
              })),
            },
            etag ? { 'if-match': etag } : {},
          ),
        ),
        200,
      )
      await publish(key)
    },
  }
}

/** The whole trial. Each step is named, so a failure says which. */
async function tryBeside(candidate: string, older: string, server: string): Promise<void> {
  const work = mkdtempSync(join(tmpdir(), 'crombolo-beside-'))
  const nodes: Node[] = []
  const database = await freshDatabase(server)
  let packed: ReturnType<typeof packedRegistry> | undefined
  const step = async <T>(what: string, does: () => Promise<T>): Promise<T> => {
    const from = Date.now()
    try {
      const result = await does()
      console.log(`  ok  ${what} (${((Date.now() - from) / 1000).toFixed(1)}s)`)
      return result
    } catch (error) {
      // What a node prints of a failure comes just after its answer.
      await Bun.sleep(2_000)
      const tails = nodes.map(
        (node) => `\n── ${node.name} ──\n${node.output().split('\n').slice(-40).join('\n')}`,
      )
      throw new Error(
        `${candidate} failed beside ${older}, at: ${what}\n\n${(error as Error).message}\n${tails.join('\n')}`,
      )
    }
  }
  const started = async (starting: Promise<Node>) => {
    const node = await starting
    nodes.push(node)
    return node
  }
  const stopped = async (node: Node) => {
    nodes.splice(nodes.indexOf(node), 1)
    await node.stop()
  }
  try {
    const before = new Release(work, older, NPM, database.url)
    await step(`${older} is installed from npm, with a new site`, async () => {
      await before.installCli()
      await before.crombolo('init', '--name', 'Beside', '--template', 'basic')
      await before.installSite()
    })
    let [oldServer, oldRenderer] = await step(
      `${older} starts on a new database, a server and a renderer`,
      async () => {
        const api = await started(before.start('api', '--bundle', '.', '--publish'))
        return [api, await started(before.start('web'))] as [Node, Node]
      },
    )
    const old = await editor(oldServer)
    const home = await step(`${older} publishes a page and serves it`, async () => {
      const key = await old.home()
      await old.add(key, 'Before', 'Published before')
      await serves(oldRenderer, '/before', 'Published before')
      return key
    })

    const after = await step(`${candidate} is installed from its packed packages`, async () => {
      packAll()
      packed = packedRegistry()
      const release = new Release(work, candidate, packed.url, database.url)
      cpSync(before.site, release.site, {
        recursive: true,
        filter: (path) => !['node_modules', 'bun.lock'].includes(basename(path)),
      })
      await release.installCli()
      await release.installSite()
      return release
    })
    await step(`${candidate} upgrades the database under the running nodes`, () =>
      after.crombolo('upgrade'),
    )
    await step(`${candidate}'s copy of the site is brought up to it`, () =>
      after.crombolo('upgrade', 'check', '--fix'),
    )

    const published: Array<[string, string]> = [
      ['/before', 'Published before'],
      ['/after', 'Published after'],
      ['/', 'Changed after'],
    ]
    await step(`${older}, still running, publishes a new page and serves it`, async () => {
      await old.add(home, 'After', 'Published after')
      await serves(oldRenderer, '/after', 'Published after')
    })
    await step(`${older}, still running, changes an earlier page and serves it`, async () => {
      await old.change(home, 'Changed after')
      await serves(oldRenderer, '/', 'Changed after')
    })
    await step(`${older} serves what ${candidate} publishes beside it`, async () => {
      const newServer = await started(after.start('api'))
      await (await editor(newServer)).add(home, 'Beside', 'Published beside')
      published.push(['/beside', 'Published beside'])
      await serves(oldRenderer, '/beside', 'Published beside')
    })
    await step(
      `${older}'s renderer restarts on the upgraded database and serves it all`,
      async () => {
        await stopped(oldRenderer)
        oldRenderer = await started(before.start('web'))
        for (const [path, words] of published) await serves(oldRenderer, path, words)
      },
    )
    if (!serverRestarts(older)) {
      console.log(
        `  --  ${older}'s server is not restarted: releases before ${SERVER_RESTARTS_SINCE} refuse a newer database`,
      )
      return
    }
    await step(`${older}'s server restarts on the upgraded database and publishes`, async () => {
      await stopped(oldServer)
      oldServer = await started(before.start('api'))
      await (await editor(oldServer)).add(home, 'Last', 'Published last')
      await serves(oldRenderer, '/last', 'Published last')
    })
  } finally {
    for (const node of nodes) await node.stop()
    packed?.stop()
    await database.drop()
    rmSync(work, { recursive: true, force: true })
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      against: { type: 'string', default: 'newest' },
      version: { type: 'string' },
      'check-notes': { type: 'boolean', default: false },
    },
  })
  const which = values.against as Beside
  if (!BESIDE.includes(which)) throw new Error(`--against is ${BESIDE.join(' or ')}.`)
  const server = Bun.env.CROMBOLO_POSTGRES_URL
  if (!server) throw new Error('CROMBOLO_POSTGRES_URL names the Postgres server to try it on.')

  const manifest = JSON.parse(readFileSync(UMBRELLA_MANIFEST, 'utf8')) as { version: string }
  const candidate = manifest.version
  const pairs = besideVersions(
    candidate,
    declaredCompatibility(manifest),
    await publishedReleases(),
  )
  const line = besideLine(pairs)
  if (values['check-notes']) {
    const noted = notedBeside(readFileSync(RELEASE_NOTES, 'utf8'), candidate)
    if (noted !== line)
      throw new Error(
        `docs/release-notes.md says ${noted ? `"${noted}"` : 'nothing'} for v${candidate}, not "${line}": run bun run release:version ${candidate} again.`,
      )
  }

  const pair = values.version ? { version: values.version } : pairs[which]
  const reason = pair
    ? (pair.skipped ?? null)
    : which === 'newest'
      ? 'there is no earlier release'
      : 'the newest release is the same one'
  console.log(
    reason
      ? `${candidate} is not tried${pair ? ` beside ${pair.version}` : ''}: ${reason}.`
      : `${candidate} beside ${pair?.version}`,
  )
  if (pair && !reason) await tryBeside(candidate, pair.version, server)
}

if (import.meta.main)
  try {
    await main()
  } catch (error) {
    console.error((error as Error).message)
    process.exit(1)
  }
