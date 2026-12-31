/**
 * Story 444: a site's members held by another site. The client signs in to that site
 * as a service account by client credentials, keeps the token until it expires, and
 * calls its remote protocol (story 542), by the environment and capabilities its
 * discovery document names. The remote ports implement the member and member group
 * ports over it, so every caller of the ports reaches the other site.
 * docs/configuration.md, "The live site".
 */
import {
  type ContentTypePort,
  hasSection,
  type MemberGroupItem,
  type MemberGroupPort,
  type MemberGroupResponse,
  type MemberGroupStatus,
  type MemberGroupTreeItem,
  type MemberItem,
  type MemberPort,
  type MemberResponse,
  type PortFailure,
  type Principal,
  type SaveMember,
} from '@crombolo/api-management/domain'
import { normaliseUuid, type Page, problemDetails, problemResponse } from '@crombolo/core'
import { type AuditActor, type Db, PublicAccessRepository } from '@crombolo/data'
import { type CromboloConfig, namedLiveSite } from './config.ts'
import type { DeliveryMemberSecurity } from './delivery-members.ts'
import type { MemberAuth } from './member-auth.ts'
import { followLiveRename, type GroupRename } from './member-group-names.ts'
import type { MemberLinkOutcome } from './member-links.ts'
import {
  fieldsFilled,
  fieldsLackingAt,
  type HeldMemberType,
  lackingFields,
  lackingFor,
  lackingLines,
  MEMBER_TYPES_HELD,
  type MemberTypesHere,
  maybeLackingAt,
  memberTypesHere,
  offeredHere,
  typeLackingAt,
  valuesFor,
} from './member-types-held.ts'
import { REMOTE_DISCOVERY_PATH } from './site-public.ts'

/** The header a write carries, naming who it is for: `<id>|<name>`, each part URI-encoded. */
export const ACTING_FOR_HEADER = 'Crombolo-Acting-For'

export interface ActingFor {
  id: string
  name: string
}

/** The header's value for this person or code. Pure. */
export const actingForValue = (actor: ActingFor): string =>
  `${encodeURIComponent(actor.id)}|${encodeURIComponent(actor.name)}`

// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it removes
const CONTROL = /[\u0000-\u001f\u007f]/g

/** Whom a header names, length-limited and with control characters removed; undefined when malformed. Pure. */
export function readActingFor(value: string | null | undefined): AuditActor | undefined {
  if (!value) return undefined
  const at = value.indexOf('|')
  if (at < 1) return undefined
  try {
    const id = decodeURIComponent(value.slice(0, at)).replace(CONTROL, '').trim().slice(0, 200)
    const name = decodeURIComponent(value.slice(at + 1))
      .replace(CONTROL, '')
      .trim()
      .slice(0, 100)
    return id ? { id, name: name || null } : undefined
  } catch {
    return undefined
  }
}

/** Who a back-office user's write is for. Pure. */
export const actingForPrincipal = (principal: Pick<Principal, 'id' | 'name'>): ActingFor => ({
  id: principal.id,
  name: principal.name,
})

/**
 * Why the other site couldn't be used: it didn't answer, it refused, in its own words, or it
 * answers but runs a release without what was asked for (story 546), which is no refusal.
 */
export class MembersSourceError extends Error {
  constructor(
    readonly kind: 'unreachable' | 'refused' | 'needs-newer-release',
    message: string,
    readonly status?: number,
    readonly operationStatus?: string,
  ) {
    super(message)
  }
}

/**
 * Story 461: the other site didn't answer, timed out or failed: every member and member
 * group operation answers 503 naming its address.
 */
export class MembersSourceDown extends MembersSourceError {
  constructor(
    readonly address: string,
    message = notAnswering(address),
  ) {
    super('unreachable', message)
  }
}

/** What the Members section says while the other site isn't answering. Pure. */
export const notAnswering = (source: string) =>
  `Members are kept at ${source}, which isn't answering.`

/** Story 604: what is said of a page whose rule a change should have carried and does not. */
export const openPageSaid = (name: string) =>
  `"${name}" is only for members where this change was made, and the change does not say so. Set who may see it here, or anyone can.`

/** Story 494: a group a rule names that the site holding the members has not got. Pure. */
export const groupLackingAt = (source: string, page: string, group: string) =>
  `"${page}" is for members of "${group}", a group there is none of at ${source}, where this site's members are kept: nobody is in it until it is added there.`

/** Story 494: the rules' groups that could not be looked up, the other site not answering. Pure. */
export function groupsNotLookedUp(source: string, pages: readonly string[], few = 5): string {
  const shown = pages.slice(0, few).map((n) => `"${n}"`)
  const more = pages.length - shown.length
  const named = more > 0 ? `${shown.join(', ')} and ${more} more` : shown.join(', ')
  return `${notAnswering(source)} The member groups of ${named} could not be looked up.`
}

/** The Management API's answer to a request the other site couldn't serve; undefined for anything else. */
export function membersSourceResponse(error: unknown): Response | undefined {
  if (!(error instanceof MembersSourceError)) return undefined
  return problemResponse(
    problemDetails({
      title: error.message,
      status: error.kind === 'unreachable' ? 503 : (error.status ?? 502),
      ...(error.operationStatus ? { operationStatus: error.operationStatus } : {}),
    }),
  )
}

type Query = Record<string, string | number | boolean | readonly string[] | null | undefined>

export interface CallOptions {
  query?: Query
  body?: unknown
  actingFor?: ActingFor
  /** Story 549: headers of the call's own, such as whether the person may see personal details. */
  headers?: Record<string, string>
  /**
   * Story 546: the time limit covers the other site starting to answer, not its whole body,
   * so a large file streamed through is not cut off.
   */
  stream?: boolean
}

/** Story 461: when the other site last answered, and since when it hasn't; epoch ms. */
export interface Reachability {
  lastAnswered?: number
  downSince?: number
  /** When the last call, answered or not, ended. */
  lastHeard?: number
}

export interface MembersClient {
  /** The other site's address, as configured. */
  readonly source: string
  /** Story 461: what the calls made so far say of the other site. */
  reachability(): Reachability
  /**
   * Story 542: one of the other site's remote protocol routes, under its environment, for a
   * capability it must offer; throws `MembersSourceError` when it doesn't answer, doesn't
   * take requests from other sites, or runs a release without the capability.
   */
  remote(capability: string, method: string, path: string, options?: CallOptions): Promise<Response>
  /** Story 545: what the last call to the other site learned, and when; `unknown` before any. */
  outcome(): LiveSiteOutcome
  /**
   * Story 545: asks the other site whether it answers this site's account, by its `status`
   * route, or its discovery where it has none; never throws for an answer it gives.
   */
  status(): Promise<LiveSiteOutcome>
  /** Whether the other site offers a capability; false, too, while it can't be asked. */
  offers(capability: string): Promise<boolean>
  /** Story 547: notes how many entries wait there, as a call other than `status` learned it. */
  heardToReview(count: number): void
  /** The same client, sharing its token and what it has heard, saying things in other words. */
  speaking(words: ClientWords): MembersClient
}

/** The capability a site offers its `status` route under (story 545). */
export const LIVE_SITE_CAPABILITY = 'live-site'

/** Story 545: what was last learned of the live site. */
export type LiveSiteState = 'unknown' | 'answering' | 'not-answering' | 'refused'

export interface LiveSiteOutcome {
  state: LiveSiteState
  /** When it was learned, epoch ms. */
  at?: number
  /** The refusal, in the other site's words or this site's. */
  reason?: string
  /** Story 547: the entries waiting there for this site's account, from the last that said. */
  toReview?: number
}

/** What a client is for, in the sentences it says: members, or form entries (story 542). */
export interface ClientWords {
  /** "members", "form entries". */
  what: string
  /** The setting naming the account: "liveSite.client". */
  setting: string
  /** What the site says while the other isn't answering. */
  notAnswering(source: string): string
}

export const MEMBERS_WORDS: ClientWords = {
  what: 'members',
  setting: 'liveSite.client',
  notAnswering,
}

export interface MembersClientOptions {
  source: string
  client: { id: string; secret: string }
  fetch?: typeof fetch
  now?: () => number
  timeoutMs?: number
  words?: ClientWords
}

const TOKEN_PATH = '/umbraco/management/api/v1/security/back-office/token'
/** The remote protocol's routes, as `remote.ts` serves them. */
const REMOTE_API = '/crombolo/remote/v1'
/** Story 461: how long a call to the other site may take, unless `liveSite.timeoutMs` says. */
export const MEMBERS_TIMEOUT_MS = 5000
/** A token is given up this long before it expires, so a request never carries a dead one. */
const MARGIN_MS = 30_000
/** How long the other site's discovery document is kept. */
const DISCOVERY_MS = 10 * 60_000

/** A problem's own sentence: its detail, else its title. */
async function sentenceOf(response: Response, fallback: string): Promise<string> {
  const body = (await response
    .clone()
    .json()
    .catch(() => undefined)) as { detail?: unknown; title?: unknown; message?: unknown } | undefined
  const said = [body?.detail, body?.title, body?.message].find(
    (text): text is string => typeof text === 'string' && text.trim() !== '',
  )
  return said ?? fallback
}

async function operationStatusOf(response: Response): Promise<string | undefined> {
  const body = (await response
    .clone()
    .json()
    .catch(() => undefined)) as { operationStatus?: unknown } | undefined
  return typeof body?.operationStatus === 'string' ? body.operationStatus : undefined
}

/** The sentence for a site that takes no requests from other sites. Pure. */
export const remoteOff = (source: string, what: string) =>
  `${source} doesn't take requests from other sites, so its ${what} can't be reached from here: turn on its remote (CROMBOLO_REMOTE_ACCESS).`

/** The sentence for a site on a release that can't do this yet. Pure. */
export const needsNewerRelease = (source: string, what: string) =>
  `${source} runs an earlier release of crombolo, which can't keep ${what} for another site: upgrade it.`

export function createMembersClient(options: MembersClientOptions): MembersClient {
  const source = options.source.replace(/\/+$/, '')
  const send = options.fetch ?? fetch
  const now = options.now ?? Date.now
  const timeoutMs = options.timeoutMs ?? MEMBERS_TIMEOUT_MS
  let held: { token: string; until: number } | undefined
  let asking: Promise<string> | undefined
  let found: { environment: string; capabilities: Set<string>; until: number } | undefined
  const heard: Reachability = {}
  let last: LiveSiteOutcome = { state: 'unknown' }
  let toReview: number | undefined
  const known = (): LiveSiteOutcome => ({
    ...last,
    ...(toReview !== undefined ? { toReview } : {}),
  })

  /** Story 545: the site answered, but refused this site, in a sentence. */
  const refuse = (message: string, status = 502) => {
    last = { state: 'refused', at: now(), reason: message }
    return new MembersSourceError('refused', message, status)
  }

  const refusedAccount = (words: ClientWords) =>
    refuse(
      `${source} refused this site's service account, ${options.client.id}: check ${words.setting}.`,
    )

  const down = (words: ClientWords): never => {
    heard.lastHeard = now()
    heard.downSince ??= heard.lastHeard
    last = { state: 'not-answering', at: heard.lastHeard }
    throw new MembersSourceDown(source, words.notAnswering(source))
  }

  const reach = async (
    url: string,
    init: RequestInit,
    words: ClientWords,
    stream = false,
  ): Promise<Response> => {
    let response: Response
    const started = new AbortController()
    const timer = stream ? setTimeout(() => started.abort(), timeoutMs) : undefined
    try {
      response = await send(url, {
        ...init,
        signal: stream ? started.signal : AbortSignal.timeout(timeoutMs),
      })
    } catch {
      return down(words)
    } finally {
      clearTimeout(timer)
    }
    if (response.status >= 500) return down(words)
    heard.lastHeard = now()
    heard.lastAnswered = heard.lastHeard
    heard.downSince = undefined
    last = { state: 'answering', at: heard.lastHeard }
    return response
  }

  const signIn = async (words: ClientWords): Promise<string> => {
    const response = await reach(
      `${source}${TOKEN_PATH}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: options.client.id,
          client_secret: options.client.secret,
        }).toString(),
      },
      words,
    )
    const body = (await response.json().catch(() => undefined)) as
      | { access_token?: unknown; expires_in?: unknown }
      | undefined
    if (!response.ok || typeof body?.access_token !== 'string') throw refusedAccount(words)
    const seconds = typeof body.expires_in === 'number' ? body.expires_in : 300
    held = { token: body.access_token, until: now() + seconds * 1000 - MARGIN_MS }
    return body.access_token
  }

  const token = async (words: ClientWords): Promise<string> => {
    if (held && held.until > now()) return held.token
    asking ??= signIn(words).finally(() => {
      asking = undefined
    })
    return asking
  }

  /** The other site's environment and capabilities, from its discovery document. */
  const discovered = async (words: ClientWords) => {
    if (found && found.until > now()) return found
    const response = await reach(
      `${source}${REMOTE_DISCOVERY_PATH}`,
      { headers: { accept: 'application/json' } },
      words,
    )
    const body = (await response.json().catch(() => undefined)) as
      | { environments?: Array<{ id?: unknown }>; capabilities?: unknown }
      | undefined
    const environment = body?.environments?.[0]?.id
    if (!response.ok || typeof environment !== 'string') throw refuse(remoteOff(source, words.what))
    found = {
      environment,
      capabilities: new Set(
        Array.isArray(body?.capabilities)
          ? body.capabilities.filter((c): c is string => typeof c === 'string')
          : [],
      ),
      until: now() + DISCOVERY_MS,
    }
    return found
  }

  /** Discovery that offers `capability`, asked again once when what is kept does not. */
  const offering = async (capability: string, words: ClientWords) => {
    const fresh = !(found && found.until > now())
    const site = await discovered(words)
    if (site.capabilities.has(capability) || fresh) return site
    found = undefined
    return discovered(words)
  }

  const searchOf = (query: Query | undefined): string => {
    const search = new URLSearchParams()
    for (const [name, value] of Object.entries(query ?? {})) {
      if (value === undefined || value === null) continue
      if (Array.isArray(value)) for (const each of value) search.append(name, each)
      else search.set(name, String(value))
    }
    const text = search.toString()
    return text ? `?${text}` : ''
  }

  /** A request with this site's token, signed in again once on a 401. */
  const authorised = async (url: string, method: string, call: CallOptions, words: ClientWords) => {
    const attempt = async () =>
      reach(
        url,
        {
          method,
          headers: {
            ...call.headers,
            authorization: `Bearer ${await token(words)}`,
            accept: 'application/json',
            ...(call.body === undefined ? {} : { 'content-type': 'application/json' }),
            ...(call.actingFor ? { [ACTING_FOR_HEADER]: actingForValue(call.actingFor) } : {}),
          },
          body: call.body === undefined ? undefined : JSON.stringify(call.body),
        },
        words,
        call.stream,
      )
    let response = await attempt()
    if (response.status === 401) {
      held = undefined
      response = await attempt()
    }
    if (response.status === 401) throw refusedAccount(words)
    return response
  }

  /** A route under the other site's environment, refused in words when its remote has gone. */
  const onSite = async (
    site: { environment: string },
    method: string,
    path: string,
    call: CallOptions,
    words: ClientWords,
  ) => {
    const url = `${source}${REMOTE_API}/environments/${encodeURIComponent(site.environment)}/${path.replace(/^\/+/, '')}${searchOf(call.query)}`
    const response = await authorised(url, method.toUpperCase(), call, words)
    // A site whose remote was turned off, or whose environment was renamed, since it was found.
    if (response.status === 404) {
      const code = (await response
        .clone()
        .json()
        .catch(() => undefined)) as { code?: unknown } | undefined
      if (code?.code === 'not-enabled' || code?.code === 'no-such-environment') {
        found = undefined
        throw refuse(remoteOff(source, words.what))
      }
    }
    return response
  }

  const speaking = (words: ClientWords): MembersClient => ({
    source,
    reachability: () => ({ ...heard }),
    outcome: known,
    heardToReview(count) {
      if (Number.isInteger(count) && count >= 0) toReview = count
    },
    speaking,
    offers: (capability) =>
      offering(capability, words).then(
        (site) => site.capabilities.has(capability),
        () => false,
      ),
    async remote(capability, method, path, call = {}) {
      const site = await offering(capability, words)
      if (!site.capabilities.has(capability))
        throw new MembersSourceError(
          'needs-newer-release',
          needsNewerRelease(source, words.what),
          502,
        )
      return onSite(site, method, path, call, words)
    },
    async status() {
      try {
        const site = await offering(LIVE_SITE_CAPABILITY, words)
        // A live site on an earlier release is checked by its discovery alone.
        if (site.capabilities.has(LIVE_SITE_CAPABILITY)) {
          const response = await onSite(site, 'GET', 'status', {}, words)
          if (!response.ok)
            refuse(await sentenceOf(response, `${source} refused this site's service account.`))
          else {
            const said = (await response.json().catch(() => undefined)) as
              | { toReview?: unknown }
              | undefined
            // A live site on a release before the count says nothing of it.
            toReview =
              typeof said?.toReview === 'number' && Number.isInteger(said.toReview)
                ? Math.max(0, said.toReview)
                : undefined
          }
        }
      } catch (error) {
        if (!(error instanceof MembersSourceError)) throw error
      }
      return known()
    },
  })

  return speaking(options.words ?? MEMBERS_WORDS)
}

/** A refusal the other site gave for a read, in its words. */
async function refusedRead(response: Response): Promise<never> {
  throw new MembersSourceError(
    'refused',
    await sentenceOf(response, 'The site that holds the members refused that.'),
    response.status === 403 ? 403 : 502,
  )
}

async function json<T>(response: Response): Promise<T> {
  if (!response.ok) return refusedRead(response)
  return (await response.json()) as T
}

async function failureOf(response: Response, fallback: string): Promise<PortFailure> {
  const operationStatus = await operationStatusOf(response)
  return {
    ok: false,
    reason: await sentenceOf(response, fallback),
    status: response.status,
    ...(operationStatus ? { operationStatus } : {}),
  }
}

const createdKey = (response: Response, fallback: string): string => {
  const generated = response.headers.get('umb-generated-resource')
  if (generated) return generated
  const location = response.headers.get('location')
  return location?.split('/').pop() || fallback
}

/** What a save sends, as the Management API's member handlers read it. Pure. */
export function memberBody(input: SaveMember, forCreate: boolean): Record<string, unknown> {
  const shared = {
    email: input.email,
    username: input.username,
    isApproved: input.isApproved,
    values: input.values.map((value) => ({
      alias: value.alias,
      culture: value.culture ?? null,
      segment: value.segment ?? null,
      value: value.value,
    })),
    variants: input.variants,
    ...(input.groupKeys === undefined ? {} : { groups: input.groupKeys }),
  }
  if (forCreate)
    return {
      id: input.key,
      memberType: { id: input.memberTypeKey },
      ...shared,
      ...(input.password ? { password: input.password } : {}),
    }
  return {
    ...shared,
    isLockedOut: input.isLockedOut,
    isTwoFactorEnabled: input.isTwoFactorEnabled,
    ...(input.password ? { newPassword: input.password } : {}),
    ...(input.oldPassword ? { oldPassword: input.oldPassword } : {}),
  }
}

/** A provider a member signs in with: its id, its name there, and their id there to Sensitive data. */
export interface MemberSignIn {
  provider: string
  name: string
  declared: boolean
  subject?: string
}

/** What a reset link came to: sent, handed back, or refused as they have no password. */
export type RemoteResetLink = { sent: boolean; link?: string } | { refused: 'provider' }

/** Story 542: a call to the routes the other site keeps its members for this one under. */
export const MEMBERS_HELD = 'members-held'

/** Story 850: offered beside it where a group renamed there keeps what that site's rules open. */
export const MEMBER_GROUPS_FOLLOWED = 'member-groups-followed'
const membersHeld =
  (client: MembersClient) =>
  (method: string, path: string, options?: CallOptions): Promise<Response> =>
    client.remote(MEMBERS_HELD, method, `${MEMBERS_HELD}/${path}`, options)

/** Story 1282: the other site's member types; undefined where its release can't say. */
export async function heldMemberTypes(
  client: MembersClient,
): Promise<HeldMemberType[] | undefined> {
  if (!(await client.offers(MEMBER_TYPES_HELD))) return undefined
  const answer = await membersHeld(client)('GET', 'member-types')
  return (await json<{ items: HeldMemberType[] }>(answer)).items
}

/**
 * The other site's members, each call naming who it is for. A save that uses a member type or
 * a field that site lacks is refused by the name `types` has for it here (story 1282).
 */
export function remoteMembers(client: MembersClient, types?: MemberTypesHere) {
  const held = membersHeld(client)
  const refused = (reason: string): PortFailure => ({ ok: false, reason, status: 400 })
  const noSuchType = async (typeKey: string) =>
    refused(typeLackingAt(client.source, (await types?.byKey(typeKey))?.name ?? typeKey))
  /** Sends a save, unless it uses what that site lacks; `typeKey` is asked only where needed. */
  const saving = async (
    input: SaveMember,
    creating: boolean,
    typeKey: () => Promise<string | undefined>,
    send: (input: SaveMember) => Promise<Response>,
  ): Promise<Response | PortFailure> => {
    const fields = fieldsFilled(input.values)
    if (!creating && input.values.length === 0) return send(input)
    const there = await heldMemberTypes(client)
    const type = async (key: string | undefined) => (key ? types?.byKey(key) : undefined)
    if (there) {
      const key = await typeKey()
      const lacking = key ? lackingFor(there, key, fields) : undefined
      if (lacking && 'fields' in lacking)
        return refused(fieldsLackingAt(client.source, await type(key), lacking.fields))
      if (lacking && creating) return noSuchType(input.memberTypeKey)
      return send({ ...input, values: valuesFor(there, key, input.values) })
    }
    try {
      return await send(
        creating ? { ...input, values: input.values.filter((v) => v.value !== null) } : input,
      )
    } catch (error) {
      // Before 0.118.0 a field its type lacks failed there with no reason given.
      if (!(error instanceof MembersSourceDown) || fields.length === 0) throw error
      if ((await client.status()).state !== 'answering') throw error
      return refused(maybeLackingAt(client.source, await type(await typeKey()), fields))
    }
  }
  return {
    async byKey(key: string): Promise<MemberResponse | undefined> {
      const response = await held('GET', `members/${encodeURIComponent(key)}`)
      if (response.status === 404) return undefined
      return json<MemberResponse>(response)
    },
    async create(
      input: SaveMember,
      actingFor: ActingFor | undefined,
    ): Promise<{ ok: true; key: string } | PortFailure> {
      const response = await saving(
        input,
        true,
        async () => input.memberTypeKey,
        (sent) => held('POST', 'members', { body: memberBody(sent, true), actingFor }),
      )
      if (!(response instanceof Response)) return response
      if (response.status === 404) return noSuchType(input.memberTypeKey)
      if (response.status === 201) return { ok: true, key: createdKey(response, input.key) }
      return failureOf(response, 'The member could not be created.')
    },
    async update(
      key: string,
      input: SaveMember,
      actingFor: ActingFor | undefined,
    ): Promise<{ ok: true } | PortFailure> {
      const response = await saving(
        input,
        false,
        async () => input.memberTypeKey || (await this.byKey(key))?.memberType.id,
        (sent) =>
          held('PUT', `members/${encodeURIComponent(key)}`, {
            body: memberBody(sent, false),
            actingFor,
          }),
      )
      if (!(response instanceof Response)) return response
      if (response.ok) return { ok: true }
      return failureOf(response, 'The member could not be saved.')
    },
    async remove(key: string, actingFor: ActingFor | undefined): Promise<boolean | PortFailure> {
      const response = await held('DELETE', `members/${encodeURIComponent(key)}`, { actingFor })
      if (response.ok) return true
      if (response.status === 404) return false
      return failureOf(response, 'The member could not be deleted.')
    },
    async filter(query: Query): Promise<Page<MemberResponse>> {
      const page = await json<{ items: MemberResponse[]; total: number }>(
        await held('GET', 'members', { query }),
      )
      return { items: page.items, total: page.total }
    },
    async items(keys: readonly string[]): Promise<MemberItem[]> {
      if (keys.length === 0) return []
      return json<MemberItem[]>(await held('GET', 'members/items', { query: { id: keys } }))
    },
    async search(query: Query): Promise<Page<MemberItem>> {
      const page = await json<{ items: MemberItem[]; total: number }>(
        await held('GET', 'members/search', { query }),
      )
      return { items: page.items, total: page.total }
    },
    /** A member by their exact username, found through the filter. */
    async byUsername(username: string): Promise<MemberResponse | undefined> {
      const page = await this.filter({ filter: username, skip: 0, take: 100 })
      return page.items.find((m) => m.username.toLowerCase() === username.toLowerCase())
    },
    async byEmail(email: string): Promise<MemberResponse | undefined> {
      const page = await this.filter({ filter: email, skip: 0, take: 100 })
      return page.items.find((m) => m.email.toLowerCase() === email.toLowerCase())
    },
    /** Story 448: the identity providers a member signs in with, as the other site knows them. */
    async signIns(key: string): Promise<MemberSignIn[]> {
      const response = await held('GET', `members/${encodeURIComponent(key)}/sign-ins`)
      if (response.status === 404) return []
      return (await json<{ items: MemberSignIn[] }>(response)).items
    },
    /**
     * Story 448: a reset link, sent by the other site's mail to its reset page, or handed
     * back where it can't send; one who signs in through a provider is refused.
     */
    async resetLink(key: string, actingFor: ActingFor | undefined): Promise<RemoteResetLink> {
      const response = await held('POST', `members/${encodeURIComponent(key)}/reset-link`, {
        body: {},
        actingFor,
      })
      if (response.ok) {
        const body = (await response.json()) as { sent?: unknown; link?: unknown }
        return {
          sent: body.sent === true,
          ...(typeof body.link === 'string' ? { link: body.link } : {}),
        }
      }
      const body = (await response
        .clone()
        .json()
        .catch(() => undefined)) as { code?: unknown } | undefined
      if (body?.code === 'signs-in-through-provider') return { refused: 'provider' }
      return refusedRead(response)
    },
    /**
     * Story 448: `crombolo members link` run on the other site, against its members and its
     * member identity providers; answers its report.
     */
    async link(
      options: { provider: string; property: string; dryRun?: boolean },
      actingFor: ActingFor | undefined,
    ): Promise<MemberLinkOutcome> {
      return json<MemberLinkOutcome>(
        await held('POST', 'members/link', {
          body: {
            provider: options.provider,
            property: options.property,
            dryRun: options.dryRun === true,
          },
          actingFor,
        }),
      )
    },
  }
}

export type RemoteMembers = ReturnType<typeof remoteMembers>

/**
 * The member port over the other site. Validation is this site's; what its member types have
 * that the other site's lack is refused before it is sent (story 1282). The other site checks
 * again, and its refusals, `ManagedOutside` included, come back in its words.
 */
export function createRemoteMemberPort(
  client: MembersClient,
  options: { validate: MemberPort['validate']; types?: MemberTypesHere },
): MemberPort {
  const remote = remoteMembers(client, options.types)
  return {
    byKey: (key) => remote.byKey(key),
    validate: options.validate,
    create: (input, principal) => remote.create(input, actingForPrincipal(principal)),
    update: (key, input, principal) => remote.update(key, input, actingForPrincipal(principal)),
    remove: (key, principal) => remote.remove(key, actingForPrincipal(principal)),
    filter: (criteria) =>
      remote.filter({
        skip: criteria.skip,
        take: criteria.take,
        memberTypeId: criteria.memberTypeKey,
        memberGroupName: criteria.memberGroupName,
        isApproved: criteria.isApproved,
        isLockedOut: criteria.isLockedOut,
        filter: criteria.filter,
        orderBy: criteria.orderBy,
        orderDirection: criteria.orderDirection,
      }),
    items: (keys) => remote.items(keys),
    search: (query, paging) =>
      remote.search({
        query,
        skip: paging.skip,
        take: paging.take,
        allowedMemberTypes: paging.allowedMemberTypeKeys,
      }),
  }
}

/** The member types, those offered for a new member being the ones the other site has too. */
export const offeringHeld = (port: ContentTypePort, client: MembersClient): ContentTypePort => ({
  ...port,
  async allowedAtRoot(paging) {
    const there = await heldMemberTypes(client)
    if (!there) return port.allowedAtRoot(paging)
    const all = await port.allowedAtRoot({ skip: 0, take: 10_000 })
    const items = offeredHere(all.items, there)
    return { total: items.length, items: items.slice(paging.skip, paging.skip + paging.take) }
  },
})

export interface NamedGroup {
  key: string
  name: string
}

/** What a rename here does to this site's own rules, after the other site has answered. */
export interface GroupRenames {
  renamed(group: { key: string } & GroupRename): Promise<void>
}

/** The member group port over the other site. A rename rewrites this site's rules naming the group. */
export function createRemoteMemberGroupPort(
  client: MembersClient,
  options: { renames?: GroupRenames; onChange?: () => void } = {},
): MemberGroupPort {
  const held = membersHeld(client)
  const forWhom = (principal: Principal | undefined) =>
    principal ? actingForPrincipal(principal) : undefined
  const duplicate = async (response: Response) =>
    response.status === 400 && (await operationStatusOf(response)) === 'DuplicateName'
  const byKey = async (key: string): Promise<MemberGroupResponse | undefined> => {
    const response = await held('GET', `member-groups/${encodeURIComponent(key)}`)
    if (response.status === 404) return undefined
    return json<MemberGroupResponse>(response)
  }
  return {
    async list(paging) {
      const page = await json<{ items: MemberGroupResponse[]; total: number }>(
        await held('GET', 'member-groups', { query: { skip: paging.skip, take: paging.take } }),
      )
      return { items: page.items, total: page.total }
    },
    byKey,
    async items(keys) {
      if (keys.length === 0) return []
      return json<MemberGroupItem[]>(
        await held('GET', 'member-groups/items', { query: { id: keys } }),
      )
    },
    async tree(paging) {
      const page = await json<{ items: MemberGroupTreeItem[]; total: number }>(
        await held('GET', 'member-groups/tree', {
          query: { skip: paging.skip, take: paging.take },
        }),
      )
      return { items: page.items, total: page.total }
    },
    async create(input, principal) {
      const response = await held('POST', 'member-groups', {
        body: { name: input.name, ...(input.key ? { id: input.key } : {}) },
        actingFor: forWhom(principal),
      })
      if (response.status === 201) {
        options.onChange?.()
        return { status: 'ok', key: createdKey(response, input.key ?? '') }
      }
      if (await duplicate(response)) return { status: 'duplicate-name' }
      return refusedRead(response)
    },
    async rename(key, name, principal): Promise<MemberGroupStatus> {
      const before = await byKey(key)
      if (!before) return 'not-found'
      const response = await held('PUT', `member-groups/${encodeURIComponent(key)}`, {
        body: { name },
        actingFor: forWhom(principal),
      })
      if (response.status === 404) return 'not-found'
      if (await duplicate(response)) return 'duplicate-name'
      if (!response.ok) return refusedRead(response)
      options.onChange?.()
      if (before.name !== name) await options.renames?.renamed({ key, from: before.name, to: name })
      return 'ok'
    },
    async remove(key, principal): Promise<MemberGroupStatus> {
      const response = await held('DELETE', `member-groups/${encodeURIComponent(key)}`, {
        actingFor: forWhom(principal),
      })
      if (response.status === 404) return 'not-found'
      if (!response.ok) return refusedRead(response)
      options.onChange?.()
      return 'ok'
    },
  }
}

/** How many of this site's pages have a rule of their own naming the group. */
export async function pagesNamingGroup(db: Db, name: string): Promise<number> {
  return (await new PublicAccessRepository(db).namingGroup(name)).length
}

/** What this site names the group in, renamed with it. */
export function rulesFollowRenames(db: Db, onChange?: () => void): GroupRenames {
  return {
    async renamed({ key, from, to }) {
      await followLiveRename(db, key, { from, to })
      onChange?.()
    },
  }
}

/** The other site's member groups by name, kept for a minute unless `fresh`. */
export async function groupNamesAt(source: MembersSource, fresh = false): Promise<string[]> {
  if (fresh) source.forgetGroups()
  return (await source.groups()).map((g) => g.name)
}

const GROUPS_FOR_MS = 60_000
/**
 * Story 461: `/health`'s `members` entry. `degraded` while the other site isn't
 * answering, and since when; `unknown` before anything has asked it. Story 545: `state`
 * is the live site's last outcome, a refusal included.
 */
export interface MembersSourceHealth {
  status: 'answering' | 'degraded' | 'unknown'
  state: LiveSiteState
  since: string | null
  lastAnswered: string | null
}

/** The entry for what the calls so far say. Pure. */
export function membersHealthOf(
  heard: Reachability,
  outcome: LiveSiteOutcome = { state: 'unknown' },
): MembersSourceHealth {
  const at = (ms: number | undefined) => (ms === undefined ? null : new Date(ms).toISOString())
  const status =
    heard.downSince !== undefined
      ? 'degraded'
      : heard.lastAnswered !== undefined
        ? 'answering'
        : 'unknown'
  return {
    status,
    state: outcome.state,
    since: at(heard.downSince),
    lastAnswered: at(heard.lastAnswered),
  }
}

/** Everything this site keeps of the other site: the client, and its groups for a minute. */
export interface MembersSource {
  readonly source: string
  readonly client: MembersClient
  readonly members: RemoteMembers
  /** Every group by key and name, for rendering and preview here: kept for a minute. */
  groups(): Promise<NamedGroup[]>
  /** Forgets the groups kept, after a change made from here. */
  forgetGroups(): void
  /** Whether the other site answers this site's account now. */
  answering(): Promise<{ ok: true } | { ok: false; message: string }>
  /**
   * Story 461: `/health`'s entry, from the last call made. Story 545: it never calls the
   * live site itself.
   */
  health(): MembersSourceHealth
}

export function createMembersSource(
  client: MembersClient,
  options: {
    now?: () => number
    onGroups?: ((groups: NamedGroup[]) => void) | undefined
  } = {},
): MembersSource {
  const now = options.now ?? Date.now
  let kept: { groups: NamedGroup[]; until: number } | undefined
  const members = remoteMembers(client)
  const held = membersHeld(client)
  const all = async (): Promise<NamedGroup[]> => {
    const found: NamedGroup[] = []
    for (let skip = 0; ; skip += 500) {
      const page = await json<{ items: MemberGroupResponse[]; total: number }>(
        await held('GET', 'member-groups', { query: { skip, take: 500 } }),
      )
      found.push(...page.items.map((g) => ({ key: normaliseUuid(g.id), name: g.name })))
      if (page.items.length === 0 || found.length >= page.total) break
    }
    return found.sort((a, b) => a.name.localeCompare(b.name))
  }
  const answering = async (): Promise<{ ok: true } | { ok: false; message: string }> => {
    try {
      const response = await held('GET', 'member-groups', { query: { skip: 0, take: 1 } })
      if (response.ok) return { ok: true }
      return {
        ok: false,
        message: await sentenceOf(response, 'The site that holds the members refused that.'),
      }
    } catch (error) {
      if (error instanceof MembersSourceError) return { ok: false, message: error.message }
      throw error
    }
  }
  return {
    source: client.source,
    client,
    members,
    answering,
    health: () => membersHealthOf(client.reachability(), client.outcome()),
    async groups() {
      if (kept && kept.until > now()) return kept.groups
      const groups = await all()
      kept = { groups, until: now() + GROUPS_FOR_MS }
      options.onGroups?.(groups)
      return groups
    },
    forgetGroups() {
      kept = undefined
    },
  }
}

/**
 * The live site's members, when `liveSite` is set (story 545); undefined when members are this
 * site's own. Over `client` when given, the one client the server keeps for the live site.
 */
export function membersSourceFor(
  config: Pick<CromboloConfig, 'liveSite'>,
  options: {
    fetch?: typeof fetch
    client?: MembersClient
    /** Story 850: told of its groups each time they are listed. */
    onGroups?: (groups: NamedGroup[]) => void
  } = {},
): MembersSource | undefined {
  const live = namedLiveSite(config)
  if (!live) return undefined
  return createMembersSource(
    options.client?.speaking(MEMBERS_WORDS) ??
      createMembersClient({
        source: live.address,
        client: live.client,
        fetch: options.fetch,
        timeoutMs: live.timeoutMs,
      }),
    { onGroups: options.onGroups },
  )
}

/** The sentence a path this site no longer serves for members gives. Pure. */
export const membersKeptAt = (source: string) =>
  `Members are kept at ${source}: they sign in, register and are managed there.`

const keptAt = (source: string) =>
  Response.json(
    { message: membersKeptAt(source) },
    { status: 404, headers: { 'cache-control': 'no-store' } },
  )

/**
 * Member sign-in, registration, reset and external sign-in, off: this site holds no
 * members, so nobody is signed in and every member route answers 404. Public Access
 * still decides, and a protected page sends a visitor to its sign-in page.
 */
export function memberAuthOff(auth: MemberAuth, source: string): MemberAuth {
  return {
    ...auth,
    resolve: async () => undefined,
    session: async () => undefined,
    visiting: async () => undefined,
    byKey: async () => undefined,
    handle: async () => keptAt(source),
    sendResetLink: async () => ({ refused: 'unavailable' }),
    externalSignInUrl: () => undefined,
  }
}

/** The Delivery API's member routes, off, for the same reason. */
export function deliveryMembersOff(
  security: DeliveryMemberSecurity,
  source: string,
): DeliveryMemberSecurity {
  return {
    ...security,
    member: async () => undefined,
    handle: async () => keptAt(source),
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const noStore = { 'cache-control': 'no-store' }
const said = (status: number, message: string) =>
  Response.json({ message }, { status, headers: noStore })

/**
 * The back office's view of where members are kept, to whoever holds Members:
 * `{pluginPath}/api/members-source` says where and whether it answers;
 * `…/member-groups/{key}/rules` counts this site's pages whose rules name a group, for
 * the warning before a rename; `…/members/{key}/manager` says who keeps a member there.
 */
export function createMembersSourceApi(
  db: Db,
  source: MembersSource | undefined,
  groups: () => MemberGroupPort | undefined,
) {
  return {
    async status(principal: Principal): Promise<Response> {
      // Asked as every back office loads: someone without Members has nothing to show, and
      // is told nothing of the other site, rather than refused.
      if (!source || !hasSection(principal, 'members'))
        return Response.json({ source: null }, { headers: noStore })
      const answer = await source.answering()
      const there = answer.ok
        ? await heldMemberTypes(source.client).catch(() => undefined)
        : undefined
      const here = there ? await memberTypesHere(db).all() : []
      return Response.json(
        {
          source: source.source,
          answering: answer.ok,
          ...(there
            ? {
                lacking: lackingLines(source.source, here, there),
                lackingFields: lackingFields(source.source, here, there),
              }
            : {}),
          ...(answer.ok ? {} : { message: answer.message }),
        },
        { headers: noStore },
      )
    },

    async groupRules(principal: Principal, key: string): Promise<Response> {
      if (!hasSection(principal, 'members')) return said(403, 'This user may not use Members.')
      if (!UUID.test(key)) return said(404, 'There is no such member group.')
      try {
        const group = await groups()?.byKey(key)
        if (!group) return said(404, 'There is no such member group.')
        return Response.json(
          {
            name: group.name,
            pages: await pagesNamingGroup(db, group.name),
            rewritten: Boolean(source),
            ...(source ? { followed: await source.client.offers(MEMBER_GROUPS_FOLLOWED) } : {}),
          },
          { headers: noStore },
        )
      } catch (error) {
        const answered = membersSourceResponse(error)
        if (answered) return answered
        throw error
      }
    },

    async manager(request: Request, principal: Principal, key: string): Promise<Response> {
      if (!source) return said(404, 'There is no such member.')
      if (!hasSection(principal, 'members')) return said(403, 'This user may not use Members.')
      if (request.method === 'DELETE')
        return Response.json(
          {
            message: `A member is handed back to the site at ${source.source}, by whoever keeps them.`,
            operationStatus: 'ManagedOutside',
          },
          { status: 403, headers: noStore },
        )
      if (request.method !== 'GET') return new Response(null, { status: 405 })
      if (!UUID.test(key)) return said(404, 'There is no such member.')
      try {
        const member = await source.members.byKey(key)
        if (!member) return said(404, 'There is no such member.')
        return Response.json({ managedBy: member.managedBy ?? null }, { headers: noStore })
      } catch (error) {
        const answered = membersSourceResponse(error)
        if (answered) return answered
        throw error
      }
    },
  }
}
