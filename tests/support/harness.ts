/**
 * A signed-in server for tests: boots the real app, signs in, and carries
 * cookies so subsequent calls are authenticated.
 */
import { existsSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  AuthStore,
  DEFAULT_SCOPE,
  generateToken,
  parseCookies,
  REMOTE_CLIENT_ID,
} from '@crombolo/auth'
import { MAIN_MERGE_ONLY_WORDS } from '@crombolo/content'
import { MANAGEMENT_API_PATH, managementApiPath, RemotePermissions } from '@crombolo/core'
import { UserGroupRepository } from '@crombolo/data'
import {
  type CromboloConfig,
  createServer as createSiteServer,
  DEFAULTS,
  loadConfig,
  type ServerHandle,
  type ServerOptions,
} from '@crombolo/server'
import { writeMainDirectly } from '../../packages/server/src/main-written.ts'
import { isAboutMain, mainWritten } from './about-main.ts'
import { watchChange, watchServer } from './answers.ts'
import { answeredBy } from './as-jobs.ts'
import { migratedSqlite, resetPostgresSchema } from './db.ts'
import { publishedAlone, undoPublished } from './in-main.ts'
import { writeToMain } from './main-writes.ts'
import { countSecondAsk } from './second-asks.ts'

/**
 * The views cache, per test process *and* per site.
 *
 * Relative on purpose, so `loadConfig` resolves it against whichever `siteDir`
 * is in play. Both halves matter:
 *
 * - **Per site**, which the default `.crombolo/views` already gave: the cache is
 *   content-addressed, so two fixture sites whose views happen to be identical
 *   would otherwise share a generation, and evicting it would pull the files out
 *   from under whichever server still needed them.
 * - **Per process**, which it did not: two suites at once — two
 *   `docker compose run`s, or one file beside a full run — compute the same
 *   generation hash under the same default site, and one renames
 *   `.partial-<hash>` while the other is still writing into it
 *   (`render/src/snapshots.ts`). Every render in the losing process then fails
 *   with ENOENT.
 */
const VIEWS_CACHE = join('.crombolo', `views-${Bun.env.CROMBOLO_TEST_RUN ?? process.pid}`)

/** The default site's copy; a fixture site's goes with the fixture. */
process.on('exit', () => {
  rmSync(join(import.meta.dir, '..', '..', VIEWS_CACHE), { recursive: true, force: true })
})

export const ORIGIN = 'http://localhost'
/**
 * Where the editor is mounted. Derived, so moving it is one change in
 * `@crombolo/core` rather than a sweep through the suite; `V1`, the Management
 * API, moves with it. Umbraco's own path answers too (`LEGACY_V1`).
 */
export const BACKOFFICE = DEFAULTS.backOfficePath
export const V1 = managementApiPath(DEFAULTS.backOfficePath)
export const LEGACY_V1 = MANAGEMENT_API_PATH
const SECURITY = `${V1}/security/back-office`
export const ADMIN = { username: 'admin@crombolo.local', password: 'test-password' }

class Jar {
  #cookies: Map<string, string>

  constructor(header = '') {
    this.#cookies = parseCookies(header)
  }

  absorb(response: Response): void {
    for (const header of response.headers.getSetCookie()) {
      const [pair] = header.split(';')
      for (const [name, value] of parseCookies(pair ?? '')) {
        if (value === '') this.#cookies.delete(name)
        else this.#cookies.set(name, value)
      }
    }
  }

  get header(): string {
    return [...this.#cookies].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; ')
  }
}

export interface Harness {
  server: ServerHandle
  /** Closing the harness closes the server, watcher and poller included. */
  db: { close(): Promise<void> }
  call(path: string, init?: RequestInit): Promise<Response>
  json<T = unknown>(path: string, init?: RequestInit): Promise<T>
  post(path: string, body: unknown): Promise<Response>
  put(path: string, body: unknown): Promise<Response>
  del(path: string): Promise<Response>
  /** An access token for this session, as a command line or a remote sends one. */
  bearer(): Promise<string>
  /** The signed-in session's Cookie header, for a WebSocket or another client. */
  cookie(): string
}

export interface HarnessOptions {
  config?: Partial<CromboloConfig>
  /** Keep the Postgres schema: a second instance on the same database. */
  keepDatabase?: boolean
  /** What `createServer` is told beyond its config, such as how to restart (story 241). */
  server?: ServerOptions
  /**
   * The story that takes this test on, for one about a change made straight to Main. Any other
   * puts what it needs there with `in-main.ts`, and is stopped where it writes to Main itself.
   */
  writesMain?: string
  /** Whether Main is written directly now, in place of what `writesMain` says. */
  mainWritten?: () => boolean
  /**
   * Each change asked of Main is made in a workspace of its own and published, whoever asks. For
   * a test that makes what it needs one request at a time; `inMain` publishes once for them all.
   */
  eachPublished?: boolean
  /**
   * Beside `eachPublished`: the change an undo makes is published too, for whoever undid it. Not in
   * a file about undoing, which publishes it in the open with `undone.ts`.
   */
  undoesPublished?: boolean
  /** For a test about what Main refuses: each change is asked of Main as it is, and answered by it. */
  asksMain?: boolean
}

/** On one request: asked of Main as it is, whatever its site does with the others. */
export const ASKS_MAIN = 'x-test-asks-main'

/** How a change asked of Main is taken, for the sites that say. */
const askedOfMain = new WeakMap<ServerHandle, 'written' | 'published' | 'asked'>()

/** For `earlier-release.ts` alone: what is asked of Main is written there. */
export const writesDirectly = (server: ServerHandle): void => {
  askedOfMain.set(server, 'written')
}

/**
 * A site's own `components/`, beside its `schemaDir`, where a test gives the one and not the
 * other: its types, forms and workflows are kept there (stories 520, 527).
 */
function siteComponents(config: Partial<CromboloConfig> = {}): Partial<CromboloConfig> {
  if (!config.schemaDir || config.componentsDir) return {}
  const componentsDir = join(dirname(config.schemaDir), 'components')
  return existsSync(componentsDir) ? { componentsDir } : {}
}

/**
 * A components folder of the site's own, where a test that publishes gives no folder: the one a
 * run shares has the types of the sites before it, which a publish would clash with.
 */
function ownComponents({ eachPublished, config }: HarnessOptions): Partial<CromboloConfig> {
  if (!eachPublished || config?.schemaDir || config?.siteDir) return {}
  return { componentsDir: `${Bun.env.CROMBOLO_COMPONENTS_DIR}-${crypto.randomUUID()}` }
}

/**
 * A site's stylesheets, scripts and public files in its own folder, where a test gives one and
 * not them: left to their defaults they are the checkout's own `css/`, `scripts/` and `public/`,
 * which a whole-site replace would swap out (story 689).
 */
function siteFolders(config: Partial<CromboloConfig> = {}): Partial<CromboloConfig> {
  if (!config.siteDir) return {}
  return {
    stylesheetsDir: join(config.siteDir, 'css'),
    scriptsDir: join(config.siteDir, 'scripts'),
    publicDir: join(config.siteDir, 'public'),
  }
}

/**
 * The server as the product starts it, watched for errors (story 948). A test starts one from
 * here, never from `@crombolo/server`: `tests/answers.test.ts` holds it to that.
 */
export async function createServer(
  config?: CromboloConfig,
  options?: ServerOptions,
): Promise<ServerHandle> {
  return watchServer(await createSiteServer(config, options))
}

/** A server nobody has signed in to: for what a visitor, or a site with no administrator, sees. */
export async function bootServer(options: HarnessOptions = {}): Promise<ServerHandle> {
  if (!options.keepDatabase) await resetPostgresSchema()
  const config = loadConfig({
    componentsCacheDir: VIEWS_CACHE,
    ...ownComponents(options),
    ...siteFolders(options.config),
    ...siteComponents(options.config),
    ...options.config,
  })
  writeMainDirectly(config, options.mainWritten ?? mainWritten(options.writesMain))
  const inMemory = config.dialect === 'sqlite' && config.sqliteFile === ':memory:'
  const server = await createServer(config, {
    ...(inMemory ? { openDatabase: migratedSqlite } : {}),
    ...options.server,
  })
  if (options.writesMain) askedOfMain.set(server, 'written')
  else if (options.eachPublished) askedOfMain.set(server, 'published')
  else if (options.asksMain) askedOfMain.set(server, 'asked')
  if (options.undoesPublished) publishesUndoes.add(server)
  // Closing a test's database closes its server first, so its jobs stop with it.
  // Left running, they held locks the next file's schema reset deadlocked on (Postgres).
  const closeDb = server.db.close.bind(server.db)
  let closed: Promise<void> | undefined
  server.db.close = () => {
    if (closed) return closed
    let inner: Promise<void> | undefined
    server.db.close = () => (inner ??= closeDb())
    closed = server.close()
    return closed
  }
  return server
}

export async function signedInServer(options: HarnessOptions = {}): Promise<Harness> {
  return signIn(await bootServer(options), ADMIN)
}

/**
 * Gives the Administrators group "Install code on this site", which being an
 * administrator never does: a whole-site push needs it (story 336).
 */
export async function giveAdminsInstallCode(h: Harness): Promise<void> {
  const groups = new UserGroupRepository(h.server.db)
  const admin = await groups.byAlias('admin')
  if (!admin) throw new Error('no admin group')
  await groups.save({
    ...admin,
    permissions: [...new Set([...admin.permissions, RemotePermissions.InstallCode])],
  })
}

/**
 * A second signed-in client, in a group named by alias — for checking that a
 * route asks for more than a session. `writer` holds Content and not Settings.
 */
export async function signInAsGroup(
  h: Harness,
  groupAlias = 'writer',
  email = `${groupAlias}@example.com`,
): Promise<Harness> {
  const groups = await h.json<{ items: { id: string; alias: string }[] }>(
    `${V1}/user-group?take=100`,
  )
  const group = groups.items.find((candidate) => candidate.alias === groupAlias)?.id
  if (!group) throw new Error(`There is no user group with the alias "${groupAlias}".`)
  const created = await h.post(`${V1}/user`, {
    kind: 'Default',
    email,
    userName: email,
    name: email,
    userGroupIds: [{ id: group }],
  })
  if (created.status !== 201)
    throw new Error(`Creating the user failed with ${created.status}: ${await created.text()}`)
  const key = created.headers.get('umb-generated-resource') as string
  const reset = await h.json<{ resetPassword: string }>(`${V1}/user/${key}/reset-password`, {
    method: 'POST',
  })
  return signIn(h.server, { username: email, password: reset.resetPassword })
}

const DOCUMENT_SAVE =
  /\/management\/api\/v1\/document\/([0-9a-f-]{36})(?:\/update-and-publish|\/patch)?$/i

/** Whether a change was refused because it was asked of Main, where nothing was changed. */
const refusedByMain = async (answer: Response): Promise<boolean> =>
  answer.status === 409 && (await answer.clone().text()).includes(MAIN_MERGE_ONLY_WORDS)

const publishesUndoes = new WeakSet<ServerHandle>()
const undoes = new WeakMap<ServerHandle, string[]>()
/** The undos whose change was published for the test, on a site made with `undoesPublished`. */
export const undoesPublished = ({ server }: Pick<Harness, 'server'>): readonly string[] =>
  undoes.get(server) ?? []

const secondAsks = new WeakMap<ServerHandle, string[]>()
/** What a site made with `eachPublished` was asked of Main, refused, and asked again in a workspace. */
export const askedAgain = ({ server }: Pick<Harness, 'server'>): readonly string[] =>
  secondAsks.get(server) ?? []

/** A client of `server` signed in as `credentials`, through the same flow the backoffice uses. */
export async function signIn(
  server: ServerHandle,
  credentials: { username: string; password: string },
): Promise<Harness> {
  const client = clientOf(server, new Jar())
  const login = await client.call(`${SECURITY}/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(credentials),
  })
  if (login.status !== 200) throw new Error(`Test login failed with ${login.status}`)
  return client
}

/** A client carrying a session its database already has, by the Cookie header another gave. */
export const resumed = (server: ServerHandle, cookie: string): Harness =>
  clientOf(server, new Jar(cookie))

function clientOf(server: ServerHandle, jar: Jar): Harness {
  const send = async (path: string, init: RequestInit = {}): Promise<Response> => {
    const headers = new Headers(init.headers)
    if (jar.header) headers.set('cookie', jar.header)
    const response = await answeredBy(
      server,
      new Request(`${ORIGIN}${path}`, { ...init, headers, redirect: 'manual' }),
    )
    jar.absorb(response)
    return response
  }
  /**
   * As the backoffice does (story 172): a save of a page names the revision it
   * was based on, read just before when the test did not say. A test about
   * revisions sends its own `If-Match`, or `x-test-no-if-match` to send none.
   */
  const changing = async (path: string, init: RequestInit, method: string): Promise<Response> => {
    const page = DOCUMENT_SAVE.exec(path.split('?')[0] ?? '')
    const headers = new Headers(init.headers)
    if (headers.has('x-test-no-if-match')) {
      headers.delete('x-test-no-if-match')
      return send(path, { ...init, headers })
    }
    if (page && (method === 'PUT' || method === 'PATCH') && !headers.has('if-match')) {
      // Read where it is saved: a workspace's copy has a revision of its own.
      const workspace = headers.get('crombolo-workspace')
      const read = await send(
        `${V1}/document/${page[1]}`,
        workspace ? { headers: { 'crombolo-workspace': workspace } } : {},
      )
      const etag = read.headers.get('etag')
      if (etag) headers.set('if-match', etag)
      // Deleted meanwhile by a concurrent writer: let the save answer for a missing page.
      else if (read.status === 404) headers.set('if-match', '*')
      return send(path, { ...init, headers })
    }
    return send(path, init)
  }
  /** A change refused fails the test unless it looks at the answer (story 948). */
  const call = async (path: string, init: RequestInit = {}): Promise<Response> => {
    const method = (init.method ?? 'GET').toUpperCase()
    const said = new Headers(init.headers)
    if (said.has(ASKS_MAIN)) {
      said.delete(ASKS_MAIN)
      return watchChange(method, path, () => changing(path, { ...init, headers: said }, method))
    }
    const taken = isAboutMain() ? 'written' : askedOfMain.get(server)
    const change =
      taken === 'written' || taken === 'asked'
        ? undefined
        : writeToMain(method, path, new Headers(init.headers))
    if (change && taken === 'published')
      return publishedAlone(client, path, init, () =>
        watchChange(method, path, () => changing(path, init, method)),
      )
    if (change)
      throw new Error(
        `${method} ${path} (${change}) writes to Main. Put what a test needs there with tests/support/in-main.ts (docs/testing.md, "What a test needs in Main").`,
      )
    if (method === 'GET' || method === 'HEAD') return send(path, init)
    if (taken === 'published' && !new Headers(init.headers).has('crombolo-workspace')) {
      // A route of Crombolo's own that Main refused, asked again in a workspace that is published.
      const asked = await changing(path, init, method)
      if (!(await refusedByMain(asked)))
        return watchChange(method, path, async () => {
          if (
            publishesUndoes.has(server) &&
            (await undoPublished(client, path, init, asked)) === 'published'
          ) {
            undoes.set(server, [...undoesPublished(client), path])
            countSecondAsk(`undo published: ${path}`)
          }
          return asked
        })
      secondAsks.set(server, [...askedAgain(client), `${method} ${path}`])
      countSecondAsk(`asked again: ${method} ${path}`)
      return watchChange(method, path, () => publishedAlone(client, path, init, async () => asked))
    }
    return watchChange(method, path, () => changing(path, init, method))
  }

  const withBody = (method: string) => async (path: string, body: unknown) =>
    call(path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })

  const client: Harness = {
    server,
    db: { close: () => server.close() },
    call,
    async json<T>(path: string, init?: RequestInit): Promise<T> {
      const response = await call(path, init)
      if (!response.ok) {
        throw new Error(`${path} responded ${response.status}: ${await response.text()}`)
      }
      return (await response.json()) as T
    },
    post: withBody('POST'),
    put: withBody('PUT'),
    del: (path: string) => call(path, { method: 'DELETE' }),
    cookie: () => jar.header,
    async bearer() {
      const session = [...parseCookies(jar.header)].find(([name]) => /umbSession/.test(name))?.[1]
      const store = new AuthStore(server.db)
      const row = await store.findSession(session as string)
      const token = generateToken()
      await store.createToken({
        token,
        type: 'access',
        userId: row?.userId as number,
        sessionId: session as string,
        clientId: REMOTE_CLIENT_ID,
        scope: DEFAULT_SCOPE,
        expiresAt: new Date(Date.now() + 20 * 60_000),
      })
      return token
    },
  }
  return client
}
