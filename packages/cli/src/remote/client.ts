/**
 * The CLI's side of the remote protocol (story 108, `docs/remote-protocol.md`):
 * discovery, signing in by the device grant, and the API — jobs, downloads,
 * uploads and media — under a sign-in kept in the keychain and refreshed as it
 * runs out.
 */

import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import type { AnswersLost } from '@crombolo/data'
import {
  freshAccessToken,
  type Keychain,
  type RemoteSignIn,
  readSignIn,
  saveSignIn,
} from '@crombolo/server/remote-credentials'
import {
  BUNDLE_FORMAT_VERSION,
  MEDIA_LANGUAGES,
  OLDEST_BUNDLE_FORMAT_VERSION,
  PLAIN_BUNDLE_FORMAT_VERSION,
} from '@crombolo/transfer'
import { acceptHeaders } from '../support/accept.ts'

export const PROTOCOL_VERSION = '1'

export interface Discovery {
  protocol: string
  versions: string[]
  name: string
  api: string
  auth: {
    deviceAuthorization: string
    token: string
    clientId: string
    grantType: string
    /** Signing in from CI (story 160), when the remote takes it. */
    ci?: {
      tokenExchange: string
      grantType: string
      subjectTokenType: string
      audience: string
      issuers: string[]
    }
  }
  capabilities: string[]
  environments: Array<{ id: string; name: string; protected: boolean }>
  /** The bundle formats it reads, oldest and newest; absent before story 306. */
  bundleFormats?: [number, number]
  /** A guide for agents working on a site from this remote (story 370). */
  agents?: { guide?: string }
}

/**
 * Why this CLI and a remote cannot exchange site packages, or undefined when they
 * can (story 306): what one side writes the other must read. `writes` is the format of a
 * package already made; before that, the least there can be (story 581). Pure.
 */
export function bundleFormatProblem(
  discovery: Pick<Discovery, 'bundleFormats' | 'name'> & { capabilities?: readonly string[] },
  direction: 'send' | 'receive',
  writes = PLAIN_BUNDLE_FORMAT_VERSION,
): string | undefined {
  const [oldest, newest] = discovery.bundleFormats ?? [0, 0]
  const remote = discovery.bundleFormats
    ? `${discovery.name} reads bundle formats ${oldest} to ${newest}`
    : `${discovery.name} is a release from before site packages`
  const reads = discovery.capabilities?.includes(MEDIA_LANGUAGES)
    ? Math.max(newest, BUNDLE_FORMAT_VERSION)
    : newest
  if (direction === 'send' && !(oldest <= writes && writes <= reads))
    return `${remote}, and this crombolo writes format ${writes}: upgrade ${reads < writes ? 'the remote' : 'this crombolo'} first.`
  if (
    direction === 'receive' &&
    !(OLDEST_BUNDLE_FORMAT_VERSION <= newest && newest <= BUNDLE_FORMAT_VERSION)
  )
    return `${remote}, and this crombolo reads formats ${OLDEST_BUNDLE_FORMAT_VERSION} to ${BUNDLE_FORMAT_VERSION}: upgrade ${newest < OLDEST_BUNDLE_FORMAT_VERSION ? 'the remote' : 'this crombolo'} first.`
  return undefined
}

export interface Problem {
  status: number
  code: string
  title: string
  detail?: string
  items?: string[]
  /** How to ask for it another way. */
  hint?: string
  /** Each scheduled workspace a change is in the way of, and what (story 789). */
  scheduled?: unknown[]
  /** What members have filled in that a change would take away (story 1256). */
  lost?: AnswersLost[]
}

export class RemoteError extends Error {
  constructor(readonly problem: Problem) {
    const { title, detail } = problem
    super(detail ? (detail.startsWith(title) ? detail : `${title}: ${detail}`) : title)
  }
}

export interface Job {
  id: string
  kind: 'pull' | 'push'
  environment: string
  state: 'queued' | 'running' | 'approval-required' | 'done' | 'failed' | 'refused'
  stage?: string | null
  progress?: number | null
  pollAfter?: number
  approvalUrl?: string
  download?: { url: string; expiresAt: string; size: number | null; sha256: string | null }
  problem?: Problem
  runId?: string
  /** Story 240: what the person who approved or declined a held push said. */
  decisionComment?: string
}

/**
 * A remote that answers as a host other than the one asked (story 484): its address
 * redirects there, or every address in its answer is there. It is a person's to confirm,
 * once, and never taken silently.
 */
export class RemoteAnswersAs extends RemoteError {
  constructor(
    readonly asked: string,
    readonly host: string,
  ) {
    super({
      status: 0,
      code: 'remote-answers-as',
      title: `${asked} answers as ${host}, which is another host.`,
    })
  }
}

const LOCAL = ['localhost', '127.0.0.1', '[::1]']

/** Every address a discovery answer gives that a sign-in or a token is sent to. */
function addressesOf(body: Discovery): string[] {
  const auth = (body.auth ?? {}) as Discovery['auth'] & { people?: { tokenExchange?: string } }
  return [
    body.api,
    auth.deviceAuthorization,
    auth.token,
    ...(auth.ci ? [auth.ci.tokenExchange] : []),
    ...(auth.people ? [auth.people.tokenExchange] : []),
  ].filter((address): address is string => address !== undefined)
}

/**
 * Reads a remote's discovery document; refuses a site that is not a remote, or one
 * speaking only other versions. Every address in the answer is on the one origin trusted:
 * the address asked, or the host a person confirmed it answers as (`answersAs`). A
 * redirect to another origin is not followed. docs/remote-protocol.md.
 */
export async function discover(
  url: string,
  http: typeof fetch = fetch,
  answersAs?: string,
): Promise<Discovery> {
  const asked = new URL(url)
  const parsed = answersAs ? new URL(`${asked.protocol}//${answersAs}`) : asked
  const origin = parsed.origin
  // A sign-in crosses this connection, so it is encrypted; a site on this machine is the exception.
  const insecure = (at: URL) => at.protocol !== 'https:' && !LOCAL.includes(at.hostname)
  const plain = [parsed, asked].find(insecure)
  if (plain)
    throw new RemoteError({
      status: 0,
      code: 'insecure-remote',
      title: `${plain.origin} is not HTTPS: a remote is reached over HTTPS, so sign-ins are never sent in the clear.`,
    })
  const notARemote = () =>
    new RemoteError({
      status: 404,
      code: 'not-a-remote',
      title: `${origin} is not a crombolo remote.`,
    })
  /** Another host it answers as: a person's to confirm when it could be a remote, else refused. */
  const elsewhere = (at: URL) =>
    insecure(at)
      ? new RemoteError({
          status: 0,
          code: 'insecure-remote',
          title: `${origin} answers as ${at.origin}, which is not HTTPS.`,
        })
      : new RemoteAnswersAs(asked.origin, at.host)
  let response: Response
  // Story 561: read at the address asked, even when pinned: a host serving many sites' remotes
  // from one origin answers its own document there, naming no site.
  let at = `${asked.origin}/.well-known/crombolo-remote`
  for (let hops = 0; ; hops++) {
    try {
      response = await http(at, { redirect: 'manual' })
    } catch (error) {
      throw new RemoteError({
        status: 0,
        code: 'unreachable',
        title: `${origin} could not be reached: ${error instanceof Error ? error.message : error}`,
      })
    }
    const location =
      response.status >= 300 && response.status < 400 && response.headers.get('location')
    if (!location) break
    const next = new URL(location, at)
    if (next.origin !== origin && next.origin !== asked.origin) throw elsewhere(next)
    if (hops >= 3) throw notARemote()
    at = next.href
  }
  if (response.status === 404) throw notARemote()
  if (!response.ok) throw await problemOf(response)
  const body = (await response.json()) as Discovery
  if (body.protocol !== 'crombolo-remote') throw notARemote()
  if (!body.versions?.includes(PROTOCOL_VERSION))
    throw new RemoteError({
      status: 0,
      code: 'protocol-version',
      title: `${origin} speaks protocol ${body.versions?.join(', ') || 'none'}; this crombolo speaks ${PROTOCOL_VERSION}.`,
    })
  // Story 491: an environment's id goes into addresses and file names, so it is a plain name.
  const odd = (body.environments ?? []).find((e) => !plainEnvironmentId(e?.id))
  if (odd)
    throw new RemoteError({
      status: 0,
      code: 'remote-bad-environment',
      title: `${origin} names an environment ${JSON.stringify(odd?.id)}, which is not a plain name, so nothing is sent to it.`,
    })
  let named: URL[]
  try {
    named = addressesOf(body).map((address) => new URL(address))
  } catch {
    throw notARemote()
  }
  const others = [...new Set(named.map((a) => a.origin))].filter((o) => o !== origin)
  if (others.length === 0) return body
  // All of it on one other host is the site under another name; some of it elsewhere is not a site's doing.
  if (others.length === 1 && named.every((a) => a.origin === others[0]))
    throw elsewhere(named[0] as URL)
  throw new RemoteError({
    status: 0,
    code: 'remote-mixed-hosts',
    title: `${origin} names addresses on other hosts, so nothing is sent to it.`,
    detail: `A remote's addresses are all its own. This one names ${others.join(', ')}.`,
    items: others,
  })
}

/** Whether an environment's id is a plain name: letters, digits, `-`, `_` and `.`, not starting with a dot. */
export const plainEnvironmentId = (id: unknown): id is string =>
  typeof id === 'string' && /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,63}$/.test(id)

export interface DeviceSignInOptions {
  clientName: string
  onCode(code: string, url: string): void | Promise<void>
  http?: typeof fetch
  sleep?: (ms: number) => Promise<void>
}

/**
 * Signs in by the device grant (RFC 8628): `onCode` shows the person the code
 * and the page to approve it on, then this polls until they decide. The tokens
 * go into the keychain.
 */
export async function signIn(
  discovery: Discovery,
  keychain: Keychain,
  options: DeviceSignInOptions,
): Promise<void> {
  await saveSignIn(keychain, discovery.api, await deviceSignIn(discovery.auth, options))
}

/** The device grant against a site's own endpoints, answering the tokens it gives. */
export async function deviceSignIn(
  auth: Pick<Discovery['auth'], 'deviceAuthorization' | 'token' | 'clientId' | 'grantType'>,
  options: DeviceSignInOptions,
): Promise<RemoteSignIn> {
  const http = options.http ?? fetch
  const sleep = options.sleep ?? ((ms: number) => Bun.sleep(ms))
  const form = (url: string, fields: Record<string, string>) =>
    http(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields).toString(),
    })
  const started = await form(auth.deviceAuthorization, {
    client_id: auth.clientId,
    client_name: options.clientName,
  })
  if (!started.ok) throw new Error(`The site would not start a sign-in (${started.status}).`)
  const codes = (await started.json()) as {
    device_code: string
    user_code: string
    verification_uri: string
    verification_uri_complete?: string
    expires_in: number
    interval: number
  }
  await options.onCode(codes.user_code, codes.verification_uri_complete ?? codes.verification_uri)
  let interval = codes.interval * 1000
  const deadline = Date.now() + codes.expires_in * 1000
  for (;;) {
    await sleep(interval)
    const polled = await form(auth.token, {
      grant_type: auth.grantType,
      device_code: codes.device_code,
      client_id: auth.clientId,
    })
    const body = (await polled.json().catch(() => ({}))) as {
      error?: string
      access_token?: string
      refresh_token?: string
      expires_in?: number
    }
    if (polled.ok && body.access_token)
      return {
        accessToken: body.access_token,
        refreshToken: body.refresh_token ?? '',
        expiresAt: Date.now() + (body.expires_in ?? 0) * 1000,
        tokenUrl: auth.token,
        clientId: auth.clientId,
      }
    if (body.error === 'slow_down') interval += 5000
    else if (body.error === 'access_denied') throw new Error('The sign-in was declined.')
    else if (body.error === 'expired_token' || Date.now() > deadline)
      throw new Error('The code expired before it was approved. Sign in again.')
    else if (body.error !== 'authorization_pending')
      throw new Error(`The sign-in failed: ${body.error ?? polled.status}`)
  }
}

/** The protocol's API for one remote, as the signed-in person. */
export class RemoteClient {
  readonly discovery: Discovery
  #keychain: Keychain
  #http: typeof fetch
  #source: ((force: boolean) => Promise<string | undefined>) | undefined
  #login: string
  #personal: boolean

  /**
   * `source`, when given, supplies the token in place of the keychain: CI's,
   * for one, or with `personal` a person's command-line token (story 351).
   * `login` is the command a refusal says to run.
   */
  constructor(
    discovery: Discovery,
    keychain: Keychain,
    http: typeof fetch = fetch,
    source?: (force: boolean) => Promise<string | undefined>,
    login = 'crombolo login --profile <name>',
    personal = false,
  ) {
    this.discovery = discovery
    this.#keychain = keychain
    this.#http = http
    this.#source = source
    this.#login = login
    this.#personal = personal
  }

  /** Whether this client acts as CI by a trust rule rather than as a signed-in person. */
  get ci(): boolean {
    return this.#source !== undefined && !this.#personal
  }

  /** Where the site keeps a person's command-line tokens, under its back office. */
  get cliTokensUrl(): string {
    return this.discovery.auth.token.replace(
      /\/management\/api\/v1\/security\/back-office\/token$/,
      '/crombolo/api/cli-tokens',
    )
  }

  async signedIn(): Promise<boolean> {
    if (this.#source) return true
    return (await readSignIn(this.#keychain, this.discovery.api)) !== undefined
  }

  /** One authorised request; a 401 refreshes the sign-in once and tries again. */
  async call(url: string, init: RequestInit = {}): Promise<Response> {
    const attempt = async (force: boolean) => {
      const token = this.#source
        ? await this.#source(force)
        : await freshAccessToken(this.#keychain, this.discovery.api, this.#http, force)
      if (!token)
        throw new RemoteError({
          status: 401,
          code: 'sign-in-required',
          title: `Not signed in to ${new URL(this.discovery.api).origin}`,
          detail: `Run \`${this.#login}\` first, or in CI give the job an identity token that a trust rule on the site accepts.`,
        })
      const headers = new Headers(init.headers)
      headers.set('authorization', `Bearer ${token}`)
      for (const [name, value] of Object.entries(acceptHeaders())) headers.set(name, value)
      return this.#http(url, { ...init, headers })
    }
    const first = await attempt(false)
    if (first.status !== 401) return first
    const second = await attempt(true)
    if (second.status === 401 && this.#personal) await this.#refuseToken()
    return second
  }

  /** Why the site refused a command-line token, in its own words. */
  async #refuseToken(): Promise<void> {
    const token = await this.#source?.(false)
    const response = await this.#http(this.cliTokensUrl, {
      headers: { authorization: `Bearer ${token}` },
    }).catch(() => undefined)
    const body = (await response?.json().catch(() => ({}))) as { message?: string } | undefined
    throw new RemoteError({
      status: 401,
      code: 'token-refused',
      title: `CROMBOLO_TOKEN: ${body?.message ?? `${new URL(this.discovery.api).origin} did not accept the token.`}`,
    })
  }

  async api(path: string, init: RequestInit = {}): Promise<Response> {
    return this.call(`${this.discovery.api}/${path}`, init)
  }

  async json<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await this.api(path, init)
    if (!response.ok) throw await problemOf(response)
    return (await response.json()) as T
  }

  post<T>(path: string, body: unknown): Promise<T> {
    return this.json<T>(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  }

  environments() {
    return this.json<
      Array<{
        id: string
        name: string
        protected: boolean
        may: { pull: boolean; push: boolean }
      }>
    >('environments')
  }

  /** Waits for a job to stop moving, reporting each change; `onApproval` hears it once. */
  async settle(
    id: string,
    options: {
      onProgress?(job: Job): void
      onApproval?(job: Job): void | Promise<void>
      timeoutMs?: number
      sleep?: (ms: number) => Promise<void>
    } = {},
  ): Promise<Job> {
    const sleep = options.sleep ?? ((ms: number) => Bun.sleep(ms))
    const deadline = Date.now() + (options.timeoutMs ?? 30 * 60_000)
    let announced = false
    let last = ''
    for (;;) {
      const job = await this.json<Job>(`jobs/${id}`)
      const seen = `${job.state}|${job.stage ?? ''}|${job.progress ?? ''}`
      if (seen !== last) options.onProgress?.(job)
      last = seen
      if (job.state === 'approval-required' && !announced) {
        announced = true
        await options.onApproval?.(job)
      }
      if (job.state !== 'queued' && job.state !== 'running' && job.state !== 'approval-required')
        return job
      if (Date.now() > deadline) throw new TimedOut(job)
      await sleep((job.pollAfter ?? 2) * 1000)
    }
  }

  /** Streams a finished pull to `path`, checking it against the hash the job stated. */
  async download(job: Job, path: string): Promise<{ size: number }> {
    if (!job.download) throw new Error('The job has nothing to download.')
    const response = await this.call(job.download.url)
    if (!response.ok || !response.body) throw await problemOf(response)
    const hasher = createHash('sha256')
    const sink = createWriteStream(path)
    let size = 0
    const reader = response.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      hasher.update(value)
      size += value.length
      if (!sink.write(value)) await new Promise((r) => sink.once('drain', r))
    }
    await new Promise<void>((resolve, reject) =>
      sink.end((error?: Error | null) => (error ? reject(error) : resolve())),
    )
    if (job.download.sha256 && hasher.digest('hex') !== job.download.sha256)
      throw new Error('The download does not match the hash the remote stated; try again.')
    return { size }
  }
}

/** A job still moving when the client stopped waiting. */
export class TimedOut extends Error {
  constructor(readonly job: Job) {
    super(`Still ${job.state} when the wait ran out.`)
  }
}

export async function problemOf(response: Response): Promise<RemoteError> {
  const body = (await response.json().catch(() => ({}))) as Partial<Problem> & {
    operationStatus?: string
  }
  return new RemoteError({
    status: response.status,
    code: body.code ?? body.operationStatus ?? `http-${response.status}`,
    title: body.title ?? `The remote answered ${response.status}`,
    ...(body.detail ? { detail: body.detail } : {}),
    ...(body.items ? { items: body.items } : {}),
    ...(typeof body.hint === 'string' ? { hint: body.hint } : {}),
    ...(body.scheduled ? { scheduled: body.scheduled } : {}),
    ...(Array.isArray(body.lost) ? { lost: body.lost } : {}),
  })
}

/** SHA-256 of a file, streamed. */
export async function sha256File(path: string): Promise<string> {
  const hasher = createHash('sha256')
  for await (const chunk of Bun.file(path).stream()) hasher.update(chunk)
  return hasher.digest('hex')
}
