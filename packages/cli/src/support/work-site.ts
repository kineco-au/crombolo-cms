/**
 * Where a workspace or change command acts (story 386): this folder's site, reached in
 * this process through the remote protocol's own routes, or a hosted site's
 * environment, by `--profile` and `--env`. Either way the same paths answer, and every
 * command first names where it acts: `<site> › <env> (main)` or `… › workspace <name>`.
 */

import type { Principal } from '@crombolo/api-management/domain'
import { AuthService, AuthStore } from '@crombolo/auth'
import {
  CHANGE_JOBS,
  changeJobKind,
  createServer,
  neverStarted,
  principalOf,
  REMOTE_API_PATH,
  type ServerHandle,
} from '@crombolo/server'
import { CliError } from '../errors.ts'
import {
  chooseSite,
  enterSite,
  type HostedSite,
  type ProfileFlagValues,
} from '../profiles/choose.ts'
import { problemOf } from '../remote/client.ts'
import { acceptHeaders, LOCKED_CODE, SCHEDULED_CHANGE } from './accept.ts'
import { signedInPerson } from './acting.ts'
import { throughJob } from './change-jobs.ts'
import { databaseNamed, refuseOneDatabase } from './database-named.ts'
import { runningServer, siteOrigin } from './local-sign-in.ts'
import { SAYS_PUBLISH, throughNamesBefore } from './names-before.ts'
import { notStagedNow } from './not-staged-now.ts'
import { connectSite, needEnvironment } from './remote.ts'
import { type Io, siteConfig } from './site.ts'
import { useSettingsOf } from './site-env.ts'
import { sayToRestart } from './types.ts'

export interface WorkSite {
  kind: 'local' | 'hosted'
  /** What the site calls itself, and the environment acted on. */
  site: string
  environment: string
  /** The site as a workspace linked to one there names it (story 730). */
  link: { name: string; address: string; environment: string | null }
  /** For a site folder: the database it keeps its content in. */
  database?: string
  /** `riverside › production (main)`, or `… › workspace Spring sale`. */
  where(workspace?: string): string
  /** A request to the environment's routes, by their path under it; bytes and files are sent as they are. */
  call(
    method: string,
    path: string,
    body?: unknown,
    headers?: Record<string, string>,
  ): Promise<Response>
  /** The answer as JSON, or the site's refusal as an error. */
  json<T>(method: string, path: string, body?: unknown): Promise<T>
  /** For this folder's own site, on this machine's address: whether nothing serves it there. */
  stopped?(): Promise<boolean>
  /** For this folder's own site: names the servers that wait for a restart (story 1109). */
  sayToRestart?(io: Io): Promise<unknown>
  /** On a hosted site: where what a long request is doing is said. */
  tellsTo?(io: Io): void
  /** What the site offers; this folder's own site offers everything this CLI knows. */
  offers(capability: string): boolean
  close(): Promise<void>
}

const isBytes = (body: unknown): body is Uint8Array<ArrayBuffer> | Blob =>
  body instanceof Uint8Array || body instanceof Blob

export interface WorkSiteOptions {
  /**
   * Story 240: here, act only as the person signed in, never as the site's administrator;
   * the sentence says what needs them.
   */
  needsPerson?: string
  /** Goes on beside a broken route, action or middleware file, so that a workspace can mend it (story 1283). */
  besideBroken?: boolean
}

/** Main's key, which the workspace routes answer it by and no workspace has. */
export const MAIN = 'main'

/** Where a command acts, as it says it: this folder's site by its own name. */
export const whereOf = (site: string, environment: string) => (workspace?: string) =>
  `${site} › ${environment} ${workspace ? `› workspace ${workspace}` : '(main)'}`

/** A route's answer as JSON, or the site's refusal as an error. */
export async function jsonOf<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const problem = await problemOf(response)
    if ([SCHEDULED_CHANGE, LOCKED_CODE].includes(problem.problem.code)) throw problem
    const unavailable = notStagedNow(problem)
    if (unavailable) throw unavailable
    throw new CliError(
      response.status === 409
        ? 'conflict'
        : response.status === 403
          ? 'auth'
          : response.status === 404
            ? 'not_found'
            : 'refused',
      problem.message,
    )
  }
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}

/** Who a command in this folder acts as: the person signed in, or the site's administrator. */
export async function localPerson(server: ServerHandle): Promise<Principal> {
  const person = signedInPerson()
  if (person) return person
  const db = server.db
  const admins = await db.q
    .selectFrom('user_account as u')
    .innerJoin('user_group_member as m', 'm.user_id', 'u.id')
    .innerJoin('user_group as g', 'g.id', 'm.user_group_id')
    .select('u.id')
    .where('g.alias', '=', 'admin')
    .orderBy('u.id')
    .limit(1)
    .execute()
  const id = admins[0] ? Number(admins[0].id) : undefined
  const identity =
    id === undefined ? undefined : await new AuthService(new AuthStore(db)).identityOf(id)
  if (!identity)
    throw new CliError(
      'not_found',
      'This site has no administrator for the command line to act as.',
    )
  return principalOf(db, identity)
}

/** Story 695: a user of this site by their sign-in, acted as: `start --bundle --owner`. */
export async function personNamed(server: ServerHandle, login: string): Promise<Principal> {
  const store = new AuthStore(server.db)
  const user = await store.findUserByLogin(login)
  const identity = user ? await new AuthService(store).identityOf(Number(user.id)) : undefined
  if (!identity) throw new CliError('not_found', `There is no user ${login} on this site.`)
  return principalOf(server.db, identity)
}

/** The flags that name the same site again, for a command suggested. */
export const sameSite = (flags: ProfileFlagValues) =>
  (flags.profile ? ` --profile ${flags.profile}` : '') + (flags.env ? ` --env ${flags.env}` : '')

/** What a proxy answers when the site behind it has not yet. */
const GATEWAY_TIMEOUTS = new Set([504, 524])

/** Whether an answer, or the lack of one, leaves open what became of a request. */
export const isCutOff = (answer: unknown): boolean =>
  answer instanceof Response
    ? GATEWAY_TIMEOUTS.has(answer.status)
    : ['ECONNRESET', 'ConnectionClosed'].includes(String((answer as { code?: string }).code))

/** What a request makes that may take long, by its path with its query. */
const jobKindOf = (method: string, asked: string) => {
  const [path = '', query] = asked.split('?')
  return changeJobKind(method, path, new URLSearchParams(query))
}

const CUT_OFF = {
  publish: 'It may still be publishing',
  stage: 'The change may still be going in',
  undo: 'It may still be reverting the change',
}

/**
 * Story 607: staging, publishing and undoing go on at the site after the connection closes, so one cut
 * off says it may still be running, and how to see, rather than that it failed.
 */
export async function orCutOff(
  method: string,
  path: string,
  where: string,
  flag: string,
  send: () => Promise<Response>,
): Promise<Response> {
  const kind = jobKindOf(method, path)
  if (!kind) return send()
  const cutOff = () =>
    new CliError(
      'timeout',
      `The connection to ${where} closed before it answered. ${CUT_OFF[kind]} there.`,
      {
        hint: `See whether it finished before trying again: crombolo ${kind === 'stage' ? 'workspace list' : path.startsWith('releases') ? 'release list' : 'changes'}${flag}`,
      },
    )
  let answered: Response
  try {
    answered = await send()
  } catch (error) {
    if (isCutOff(error)) throw cutOff()
    throw error
  }
  if (isCutOff(answered)) throw cutOff()
  return answered
}

/** A hosted site's environment, as the person or CI job signed in to it. */
export async function hostedWorkSite(
  chosen: HostedSite,
  flags: ProfileFlagValues,
): Promise<WorkSite> {
  const { site, discovery, client, environment } = await connectSite(chosen)
  const env = needEnvironment(flags.env ?? environment, discovery)
  const offers = (capability: string) => discovery.capabilities?.includes(capability) ?? false
  const where = whereOf(site.name, env)()
  let tell = (line: string): void => {
    process.stderr.write(`${line}\n`)
  }
  const asked = (
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) => {
    const send = (also: Record<string, string> = {}) =>
      client.call(`${discovery.api}/environments/${env}/${path}`, {
        method,
        headers: {
          ...(isBytes(body) ? {} : { 'content-type': 'application/json' }),
          ...headers,
          ...also,
        },
        ...(body === undefined
          ? {}
          : {
              body: isBytes(body) ? body : JSON.stringify(body),
            }),
      })
    const look = (at: string) => client.call(`${discovery.api}/environments/${env}/${at}`)
    if (jobKindOf(method, path) && offers(CHANGE_JOBS))
      return throughJob({
        begin: send,
        look: (id) => look(`changes/jobs/${id}`),
        nameOf: async (key) => {
          const found = await look(`workspaces/${key}`)
          return found.ok ? ((await found.json()) as { name: string }).name : key
        },
        where,
        flags: sameSite(flags),
        tell: (line) => tell(line),
        timeout: flags.timeout,
      })
    return orCutOff(method, path, where, sameSite(flags), send)
  }
  const call = offers(SAYS_PUBLISH) ? asked : throughNamesBefore(asked, site.name)
  return {
    kind: 'hosted',
    site: site.name,
    environment: env,
    link: {
      name: site.answersAs ?? new URL(site.url).host,
      address: new URL(site.url).origin,
      environment: env,
    },
    where: whereOf(site.name, env),
    call,
    json: async (method, path, body) => jsonOf(await call(method, path, body)),
    offers,
    tellsTo(io) {
      tell = (line) => io.progress(line)
    },
    close: async () => {},
  }
}

/** The site a workspace or change command acts on. */
export async function workSite(
  flags: ProfileFlagValues,
  options: WorkSiteOptions = {},
): Promise<WorkSite> {
  const chosen = chooseSite(flags, { mayDefault: false })
  if (chosen?.kind === 'hosted') return hostedWorkSite(chosen, flags)
  if (chosen) enterSite(chosen)
  if (flags.env !== undefined)
    throw new CliError('usage', '--env is for a hosted site.', { hint: 'Name one with --profile.' })
  if (options.needsPerson && !signedInPerson())
    throw new CliError('auth', `${options.needsPerson} Sign in first.`, { hint: 'crombolo login' })
  const config = await siteConfig()
  if (await neverStarted(config))
    throw new CliError('not_found', 'This site has no database yet.', {
      hint: 'Run `crombolo start` once to create it.',
    })
  const database = databaseNamed(config)
  const server = await createServer(
    { ...config, role: 'web' },
    { watchSiteFiles: false, besideSite: true, showsNothing: options.besideBroken },
  )
  const person = await localPerson(server)
  const env = config.remote.environment
  const folder = process.cwd()
  const origin = siteOrigin(config)
  const call = async (
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) => {
    // Another site's may have been in force since.
    useSettingsOf(folder)
    return server.remoteAs(
      new Request(`${origin}${REMOTE_API_PATH}/environments/${env}/${path}`, {
        method,
        headers: {
          ...(isBytes(body) ? {} : { 'content-type': 'application/json' }),
          ...acceptHeaders(),
          ...headers,
        },
        ...(body === undefined
          ? {}
          : {
              body: isBytes(body) ? body : JSON.stringify(body),
            }),
      }),
      person,
    )
  }
  return {
    kind: 'local',
    site: config.siteName,
    environment: env,
    link: { name: config.siteName, address: folder, environment: null },
    database,
    where: whereOf(config.siteName, env),
    call,
    json: async (method, path, body) => jsonOf(await call(method, path, body)),
    sayToRestart: (io) => sayToRestart(io, server.db),
    stopped: async () => new URL(origin).hostname === 'localhost' && !(await runningServer(config)),
    offers: () => true,
    close: () => server.close(),
  }
}

/** Refuses a workspace sent between two folders of one site (story 1264). */
export const refuseOneSite = (here: WorkSite, there: WorkSite): void =>
  refuseOneDatabase({ name: here.site, ...here }, { name: there.site, ...there })

/** An open workspace, or a change with none, as `GET workspaces` lists it. */
export interface OpenPlace {
  key: string
  name: string
  state: string
  staged?: boolean
  changeOnly?: boolean
  change?: { id: string; key: string }
}

/** The open ones this person may use there: a site on an earlier release says none is only a change. */
export async function openPlaces(site: WorkSite): Promise<OpenPlace[]> {
  const { items } = await site.json<{ items: OpenPlace[] }>('GET', 'workspaces')
  return items.filter((w) => w.state === 'open' && w.key !== MAIN)
}

/**
 * A workspace by its name or key, among those this person may use there; `shared`, Main
 * itself, whose routes answer under that key (story 447).
 */
export async function workspaceNamed(
  site: WorkSite,
  name: string,
  /** Story 1148: any change with no workspace too, as a release holds one, not only one staged. */
  { changes = false }: { changes?: boolean } = {},
): Promise<{ key: string; name: string }> {
  if (name.toLowerCase() === MAIN) return { key: MAIN, name: 'Main' }
  const places = await openPlaces(site)
  const wanted = name.toLowerCase()
  const open = places.filter((w) => !w.changeOnly)
  // Story 1148: a change staged from another site is still found by its name, where no workspace has it.
  const [staged, ...more] = places.filter(
    (w) => w.changeOnly && (changes || w.staged) && w.name.toLowerCase() === wanted,
  )
  const found =
    places.find((w) => w.key === wanted) ??
    open.find((w) => w.name.toLowerCase() === wanted) ??
    staged
  if (found === staged && staged && more.length > 0 && staged.key !== wanted)
    throw new CliError('usage', `${more.length + 1} changes are called "${staged.name}".`, {
      hint: `Name one by its key: ${[staged, ...more].map((w) => w.key).join(', ')}.`,
    })
  if (!found)
    throw new CliError('not_found', `There is no open workspace "${name}" on ${site.where()}.`, {
      hint:
        open.length > 0
          ? `Open ones: ${open.map((w) => w.name).join(', ')}.`
          : '`crombolo workspace open <name>` opens one.',
    })
  return found
}
