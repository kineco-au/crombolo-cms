/**
 * Story 686: a site in a folder of its own, run with `crombolo start`, and the command line in
 * that folder spawned per step as each person signed in to it: a sign-in made by the device
 * grant through the running site, kept in a credentials file of that person's own.
 */
import { expect } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { DEVICE_CODE_GRANT, REMOTE_CLIENT_ID } from '@crombolo/auth'
import { describeDatabase } from '@crombolo/server'
import type { Ran } from '../../support/command.ts'
import { commandLive, publishedBeside } from '../../support/published.ts'
import { API, BackOffice, SECURITY } from './back-office.ts'
import { type SiteDatabase, siteDatabase } from './database.ts'
import { Visitor } from './visitor.ts'

const ROOT = resolve(import.meta.dir, '..', '..', '..')
const CLI = join(ROOT, 'packages/cli/bin/crombolo.ts')
export const ADMIN_LOGIN = 'admin@crombolo.local'
const PASSWORD = 'integration-password'

export type Run = Ran

export class StartedSite extends BackOffice {
  proc: ReturnType<typeof Bun.spawn> | undefined
  readonly folder: string
  /** All `crombolo start` has printed since the site was last started. */
  printed = ''
  #as = ADMIN_LOGIN
  #passwords = new Map<string, string>([[ADMIN_LOGIN, PASSWORD]])

  private constructor(
    readonly dir: string,
    readonly database: SiteDatabase,
  ) {
    super()
    this.folder = join(dir, 'site')
  }

  /** An empty site, `crombolo init`'s, in a folder of its own under `output/`. */
  static async make(name: string): Promise<StartedSite> {
    mkdirSync(join(ROOT, 'output'), { recursive: true })
    const dir = mkdtempSync(join(ROOT, 'output', `${name}-`))
    const site = new StartedSite(dir, await siteDatabase(dir, name))
    mkdirSync(site.folder)
    site.ok('init', '--name', 'Harbour', '--empty')
    return site
  }

  environment(extra: Record<string, string> = {}): Record<string, string> {
    const inherited = { ...(process.env as Record<string, string>) }
    for (const name of [
      'CROMBOLO_SQLITE_FILE',
      'CROMBOLO_POSTGRES_URL',
      'CROMBOLO_COMPONENTS_DIR',
      'CROMBOLO_SCHEMA_DIR',
      'CROMBOLO_MEDIA_DIR',
      'CROMBOLO_CSS_DIR',
      'CROMBOLO_SCRIPTS_DIR',
      'CROMBOLO_SITE_NAME',
      'CROMBOLO_PROFILE',
      'CROMBOLO_PROFILE_URL',
    ])
      delete inherited[name]
    return {
      ...inherited,
      ...this.database.env,
      CROMBOLO_LOGS_DIR: join(this.dir, 'logs'),
      CROMBOLO_LOG_TO_CONSOLE: 'false',
      CROMBOLO_ADMIN_PASSWORD: PASSWORD,
      CROMBOLO_PROFILES_FILE: join(this.dir, 'profiles'),
      CROMBOLO_WORKSPACES: 'true',
      CROMBOLO_CREDENTIALS: 'file',
      CROMBOLO_CREDENTIALS_FILE: this.#credentials(this.#as),
      CROMBOLO_CLI_ACCESS: this.origin ? 'sign-in' : 'open',
      ...extra,
    }
  }

  #credentials = (login: string) => join(this.dir, 'credentials', login)

  /**
   * The command line in the site's folder, as whoever was last chosen with `as`; what it changes
   * with no workspace named is published.
   */
  run(...args: string[]): Promise<Run> {
    return publishedBeside(args, (each) => this.typed(...each))
  }

  /** The same, with nothing published after it. */
  async typed(...args: string[]): Promise<Run> {
    const proc = Bun.spawn(['bun', CLI, ...args], {
      cwd: this.folder,
      env: this.environment(),
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
    })
    const [out, err] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ])
    return { code: await proc.exited, out, err }
  }

  /** Before the site starts, with nobody signed in: setting it up. */
  ok(...args: string[]): string {
    const { code, out, err } = commandLive(args, { cwd: this.folder, env: this.environment() })
    expect(code, `crombolo ${args.join(' ')}\n${out}${err}`).toBe(0)
    return out
  }

  async done(...args: string[]): Promise<string> {
    const run = await this.run(...args)
    expect(run.code, `${this.#as}: crombolo ${args.join(' ')}\n${run.out}${run.err}`).toBe(0)
    return run.out
  }

  async json<T>(...args: string[]): Promise<T> {
    return JSON.parse(await this.done(...args, '-o', 'json')) as T
  }

  /** A command refused with the exit code given, its words returned. */
  async refused(code: number, ...args: string[]): Promise<string> {
    const run = await this.run(...args)
    expect(run.code, `${this.#as}: crombolo ${args.join(' ')}\n${run.out}${run.err}`).toBe(code)
    return run.out + run.err
  }

  /** Writes files into the site's folder. */
  write(files: Record<string, string>) {
    for (const [path, text] of Object.entries(files)) {
      const file = join(this.folder, path)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, text)
    }
  }

  async start(extra: Record<string, string> = {}) {
    const proc = Bun.spawn(['bun', CLI, 'start'], {
      cwd: this.folder,
      env: {
        ...this.environment(),
        NODE_ENV: 'production',
        PORT: '0',
        CROMBOLO_SCHEMA_WRITABLE: 'true',
        CROMBOLO_ALLOW_PRIVATE_ADDRESSES: 'true',
        ...extra,
      },
      stdout: 'pipe',
      stderr: 'pipe',
    })
    this.proc = proc
    this.printed = ''
    const printing = async (stream: ReadableStream<Uint8Array>) => {
      const decoder = new TextDecoder()
      for await (const chunk of stream) this.printed += decoder.decode(chunk, { stream: true })
    }
    void printing(proc.stderr as ReadableStream<Uint8Array>).catch(() => {})
    const decoder = new TextDecoder()
    let banner = ''
    for await (const chunk of proc.stdout as ReadableStream<Uint8Array>) {
      banner += decoder.decode(chunk)
      if (banner.includes('└─')) break
    }
    this.printed += banner
    const url = /site\s+(http:\/\/\S+)/.exec(banner)?.[1] ?? ''
    if (!url) throw new Error(`the site did not start:\n${banner}`)
    void printing(proc.stdout as ReadableStream<Uint8Array>).catch(() => {})
    this.origin = new URL(url).origin
    await this.signIn(PASSWORD)
    await this.signInCli(ADMIN_LOGIN)
  }

  /** A start that gives up at its first try, as one the site's files refuse does: its words. */
  async refusedStart(): Promise<string> {
    const proc = Bun.spawn(['bun', CLI, 'start'], {
      cwd: this.folder,
      env: this.environment({ NODE_ENV: 'production', PORT: '0', CROMBOLO_BOOT_ATTEMPTS: '1' }),
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
    })
    const said = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ])
    expect(await proc.exited, said.join('')).not.toBe(0)
    return said.join('')
  }

  /** Someone invited into groups, who sets a password by the link and signs in for the command line. */
  async person(email: string, ...groups: string[]) {
    this.as(ADMIN_LOGIN)
    const invited = await this.json<{ id: string; link: string }>(
      'users',
      'invite',
      email,
      ...groups.flatMap((g) => ['--group', g]),
    )
    // The link they are sent, followed as the sign-in page follows it.
    const link = new URL(invited.link, this.origin)
    const password = `${crypto.randomUUID()}-Aa1!`
    const accepted = await fetch(`${this.origin}${API}/user/invite/create-password`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        user: { id: link.searchParams.get('userId') },
        token: link.searchParams.get('inviteCode'),
        password,
      }),
    })
    expect(accepted.status, await accepted.clone().text()).toBe(200)
    this.#passwords.set(email, password)
    await this.signInCli(email)
  }

  /** Signs `login` in to the command line by the device grant, as `crombolo login` does. */
  async signInCli(login: string) {
    const browser = new BackOffice(this.origin)
    const signedIn = await browser.send(`${SECURITY}/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: login, password: this.#passwords.get(login) }),
    })
    expect(signedIn.status, `${login}: ${await signedIn.clone().text()}`).toBe(200)
    const form = (path: string, fields: Record<string, string>) =>
      fetch(`${this.origin}${SECURITY}/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(fields).toString(),
      })
    const codes = (await (await form('device', { client_id: REMOTE_CLIENT_ID })).json()) as {
      device_code: string
      user_code: string
    }
    const decided = await browser.call('POST', `${SECURITY}/device/decide`, {
      userCode: codes.user_code,
      approve: true,
    })
    expect(decided.status, await decided.clone().text()).toBeLessThan(300)
    const tokens = (await (
      await form('token', {
        grant_type: DEVICE_CODE_GRANT,
        device_code: codes.device_code,
        client_id: REMOTE_CLIENT_ID,
      })
    ).json()) as { access_token: string; refresh_token: string; expires_in: number }
    const file = this.#credentials(login)
    mkdirSync(dirname(file), { recursive: true })
    const config = {
      dialect: this.database.env.CROMBOLO_DB as 'sqlite' | 'postgres',
      sqliteFile: this.database.env.CROMBOLO_SQLITE_FILE ?? '',
    }
    writeFileSync(
      file,
      JSON.stringify({
        [`crombolo-site ${describeDatabase(config, this.database.env.CROMBOLO_POSTGRES_URL)}`]: {
          accessToken: tokens.access_token,
          refreshToken: tokens.refresh_token,
          expiresAt: Date.now() + tokens.expires_in * 1000,
          clientId: REMOTE_CLIENT_ID,
          user: login,
        },
      }),
    )
  }

  /** Who the command line runs as from here on. */
  as(login: string) {
    this.#as = login
  }

  /** A visitor of the live site, with no cookies yet. */
  visitor = () => new Visitor(this.origin)

  /** A visitor of a workspace's site, let in by the address the command line prints. */
  async onSite(workspace: string): Promise<Visitor> {
    const { url } = await this.json<{ url: string }>('workspace', 'address', workspace)
    return Visitor.at(this.origin, url)
  }

  /** The administrator's own browser in the preview of a page's draft: Main's, or a workspace's. */
  async previewing(page: string, workspace?: string): Promise<Visitor> {
    const entered = await this.call(
      'GET',
      `${API}/document/${page}/preview-url?providerAlias=umbDocumentUrlProvider`,
      undefined,
      workspace,
    )
    expect(entered.status, await entered.clone().text()).toBe(200)
    const editor = this.visitor()
    for (const [name, value] of this.cookies()) editor.jar.set(name, encodeURIComponent(value))
    return editor
  }

  /** Saves a component as the back office's editor does, in the workspace named, or in Main. */
  async save(path: string, content: string, workspace?: string): Promise<void> {
    if (!workspace) return this.inMain((own) => this.save(path, content, own))
    const saved = await this.call(
      'PUT',
      `${API}/partial-view/${encodeURIComponent(path)}`,
      { content },
      workspace,
    )
    expect(saved.status, `${path}: ${await saved.clone().text()}`).toBe(200)
  }

  /** Waits for a page on the live site to say `text`. */
  async serves(path: string, text: string) {
    for (let n = 0; n < 60; n++) {
      if ((await this.live(path)).includes(text)) return
      await Bun.sleep(500)
    }
    expect(await this.live(path)).toContain(text)
  }

  /** The log's lines from one part of the site, `crombolo.intercepted` for one, oldest first. */
  logged(source: string): Array<Record<string, unknown>> {
    const dir = join(this.dir, 'logs')
    if (!existsSync(dir)) return []
    return readdirSync(dir)
      .sort()
      .flatMap((file) => readFileSync(join(dir, file), 'utf8').split('\n'))
      .filter((line) => line.includes(`"SourceContext":"${source}"`))
      .map((line) => JSON.parse(line) as Record<string, unknown>)
  }

  /** Ends `crombolo start`, leaving the folder and the database as they are. */
  async halt() {
    this.proc?.kill()
    await this.proc?.exited
  }

  async stop() {
    await this.halt()
    rmSync(this.dir, { recursive: true, force: true })
  }
}

/** Takes a site's webhook deliveries, by the event each says it is. */
export class Receiver {
  readonly events: string[] = []
  readonly bodies: string[] = []
  readonly server = Bun.serve({
    port: 0,
    fetch: async (request) => {
      this.events.push(request.headers.get('webhook-event') ?? '')
      this.bodies.push(await request.text())
      return new Response('ok')
    },
  })
  readonly url = `http://127.0.0.1:${this.server.port}/hook`

  /** Waits until `event` has arrived, and where `saying` is given, one whose body says it. */
  async heard(event: string, saying?: string) {
    const arrived = () =>
      this.events.some((e, n) => e === event && (!saying || this.bodies[n]?.includes(saying)))
    for (let n = 0; n < 120 && !arrived(); n++) await Bun.sleep(500)
    expect(arrived(), `${event} ${saying ?? ''}: ${this.events.join(', ')}`).toBe(true)
  }

  stop() {
    this.server.stop(true)
  }
}
