/** An earlier release, or this one packed, installed and run as somebody does: what trying them together needs. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { NPM } from './packed-registry.ts'

export const PASSWORD = 'release-beside-password'

export interface Ran {
  code: number
  out: string
  err: string
}

export interface Node {
  name: string
  url: string
  output(): string
  stop(): Promise<void>
}

/** One release installed as somebody installs it, with a Bun folder and cache of its own. */
export class Release {
  readonly #home: string
  readonly site: string

  /** `site` is a folder of its own unless one is named: an upgrade in place takes the older release's. */
  constructor(
    work: string,
    readonly version: string,
    readonly registry: string,
    readonly database: Readonly<Record<string, string>>,
    site = `site-${version}`,
  ) {
    this.#home = join(work, `bun-${version}-${registry === NPM ? 'npm' : 'packed'}`)
    this.site = join(work, site)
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
      ...this.database,
      CROMBOLO_ADMIN_PASSWORD: PASSWORD,
      CROMBOLO_SECRET_KEY: 'a-secret-key-for-a-database-thrown-away',
      CROMBOLO_LOG_TO_CONSOLE: 'true',
      ...extra,
    }
  }

  /** What a command said, and how it ended. */
  async attempt(command: string[], stdin?: string): Promise<Ran> {
    const proc = Bun.spawn(command, {
      cwd: this.site,
      env: this.environment(),
      stdin: stdin === undefined ? 'ignore' : new Blob([stdin]),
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
    return { code, out, err }
  }

  async run(command: string[], stdin?: string): Promise<string> {
    const { code, out, err } = await this.attempt(command, stdin)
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
  /** The same, for a command that may be refused. */
  tried = (...args: string[]) => this.attempt([this.#cli, ...args])
  /** The same, with what it reads from stdin. */
  told = (stdin: string, ...args: string[]) => this.run([this.#cli, ...args], stdin)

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

  /** Starts it as a server, a renderer, or the two in one, as a site of one server is. */
  async start(role: 'api' | 'web' | 'all', ...args: string[]): Promise<Node> {
    const logs = join(this.#home, `logs-${role}-${Date.now()}`)
    const name = `${this.version} ${role === 'web' ? 'renderer' : 'server'}`
    const proc = Bun.spawn([this.#cli, 'start', '--keep-admin', ...args], {
      cwd: this.site,
      env: this.environment({
        ...(role === 'all' ? {} : { CROMBOLO_ROLE: role }),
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

/** A database of its own on the server given, a copy of `from` where that is named; dropped afterwards. */
export async function freshDatabase(
  server: string,
  from?: string,
): Promise<{ url: string; env: Record<string, string>; drop(): Promise<void> }> {
  const name = `release_${crypto.randomUUID().slice(0, 8)}`
  const admin = async (statement: string) => {
    const sql = new Bun.SQL({ url: server, max: 1 })
    try {
      await sql.unsafe(statement)
    } finally {
      await sql.close()
    }
  }
  await admin(
    `CREATE DATABASE ${name}${from ? ` TEMPLATE ${new URL(from).pathname.slice(1)}` : ''}`,
  )
  const url = new URL(server)
  url.pathname = `/${name}`
  return {
    url: url.toString(),
    env: {
      CROMBOLO_DB: 'postgres',
      CROMBOLO_POSTGRES_URL: url.toString(),
      // An upgrade backs the database up first; this one is thrown away.
      CROMBOLO_PG_DUMP: 'true',
    },
    drop: () => admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`),
  }
}

/** Waits for a node to serve a page with the words in it. */
export async function serves(
  node: Node,
  path: string,
  words: string,
  withinMs = 60_000,
): Promise<void> {
  const deadline = Date.now() + withinMs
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
