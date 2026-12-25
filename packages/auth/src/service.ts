/**
 * Signing in to the back office: a browser by its session, kept while it is used, and
 * the command line, devices and API clients by tokens. docs/backoffice-hosting.md.
 */
import { type ExtensionSectionAlias, type SectionAlias, toSectionAliases } from '@crombolo/core'
import {
  AGENT_CLIENT_PREFIX,
  type AgentToolSet,
  agentClientOf,
  agentScope,
  redirectAllowed,
  setOfScope,
} from './agents.ts'
import {
  DEVICE_CODE_SECONDS,
  DEVICE_POLL_SECONDS,
  type DeviceAuthorizationRow,
  EXCHANGE_CLIENT_PREFIX,
  exchangeProviderOf,
  type SignedInDevice,
} from './device.ts'
import { hashPassword, isNativeHash, passwordConfigJson, verifyPassword } from './password.ts'
import { deriveChallenge, generateToken, timingSafeEqual } from './pkce.ts'
import type { Authorization, AuthStore, SessionRow, SignedInWith, UserRow } from './store.ts'

export const DEFAULT_SCOPE = 'offline_access'
/** The scope of a token exchanged for applying a change (story 394). */
export const APPLY_CHANGES_SCOPE = 'crombolo.apply-changes'

export interface AuthSettings {
  /** Access token lifetime. Umbraco uses a quarter of the session timeout. */
  accessTokenSeconds: number
  refreshTokenSeconds: number
  /** How long a browser's session lasts with nothing asked of it. */
  sessionSeconds: number
  /** Failed attempts before the account is locked. 0 disables lockout. */
  maxFailedLoginAttempts: number
}

export const DEFAULT_AUTH_SETTINGS: AuthSettings = {
  accessTokenSeconds: 20 * 60,
  refreshTokenSeconds: 80 * 60,
  sessionSeconds: 80 * 60,
  maxFailedLoginAttempts: 10,
}

/**
 * `user` on a refusal is for the audit log only, and never reaches the response:
 * the status alone is what the sign-in page may learn.
 */
export type LoginResult =
  | { status: 'success'; user: UserRow; sessionId: string }
  | { status: 'invalid'; user?: UserRow; lockedOut?: boolean }
  | { status: 'twoFactorRequired'; providers: string[]; user: UserRow }
  | { status: 'notAllowed'; reason: 'disabled' | 'lockedOut' | 'notApproved'; user?: UserRow }

export interface TokenGrant {
  accessToken: string
  refreshToken: string
  expiresIn: number
  issuedAt: number
  sessionId: string
  userId: number
}

export type TokenError =
  | 'invalid_grant'
  | 'invalid_request'
  | 'invalid_client'
  | 'unauthorized_client'
  // RFC 8628's answers while a device sign-in waits.
  | 'authorization_pending'
  | 'slow_down'
  | 'expired_token'
  | 'access_denied'

export type TokenResult =
  | { ok: true; grant: TokenGrant }
  | { ok: false; error: TokenError; description: string }

/** How long an administrator's session views as groups before it ends by itself (story 314). */
export const VIEW_AS_MS = 3_600_000

/** The groups a session is viewing as, and when that ends. */
export interface ViewingAs {
  groups: Array<{ key: string; name: string }>
  until: Date
}

/** An agent signed in to the MCP endpoint (story 643): its name and what it may do. */
export interface ResolvedAgent {
  clientId: string
  name: string
  toolSet: AgentToolSet
}

export interface ResolvedIdentity {
  user: UserRow
  sessionId: string
  /** The provider a token exchanged through it came by (story 364); never set for a browser's session. */
  exchangedThrough?: string
  /** The tool acting for the person, as the exchanged token named it (story 366). */
  exchangedActor?: { id: string; name: string | null }
  /** The client an API user's token was issued to (story 389). */
  viaClient?: string
  /** Exchanged for applying a change (story 394). */
  exchangedForApplying?: true
  allowedSections: Array<SectionAlias | ExtensionSectionAlias>
  groupKeys: string[]
  isAdmin: boolean
  hasAccessToAllLanguages: boolean
  permissions: string[]
  /**
   * Set while this session views as groups: everything above is theirs. Only
   * ever set for a user who is an administrator in their own right.
   */
  viewingAs?: ViewingAs
}

const identityFrom = (
  user: UserRow,
  authorization: Authorization,
): Omit<ResolvedIdentity, 'sessionId'> => ({
  user,
  allowedSections: toSectionAliases(authorization.appAliases),
  groupKeys: authorization.groupKeys,
  isAdmin: authorization.isAdmin,
  hasAccessToAllLanguages: authorization.hasAccessToAllLanguages,
  permissions: authorization.permissions,
})

const groupsOf = (authorization: Authorization) =>
  authorization.groupKeys.map((key, i) => ({ key, name: authorization.groupNames[i] ?? key }))

/**
 * Normalises login timing so a valid username with a wrong password takes the
 * same time as an unknown username. Without this, response time reveals which
 * accounts exist.
 */
async function withMinimumDuration<T>(minimumMs: number, work: () => Promise<T>): Promise<T> {
  const started = Bun.nanoseconds()
  const result = await work()
  const elapsedMs = (Bun.nanoseconds() - started) / 1_000_000
  if (elapsedMs < minimumMs) await Bun.sleep(minimumMs - elapsedMs)
  return result
}

const DUMMY_HASH_PROMISE = hashPassword(crypto.randomUUID())

/** A session in use is written as used at most this often, and lasts this much longer for it. */
const SESSION_TOUCH_MS = 60_000

export class AuthService {
  #store: AuthStore
  #settings: AuthSettings

  constructor(store: AuthStore, settings: AuthSettings = DEFAULT_AUTH_SETTINGS) {
    this.#store = store
    this.#settings = settings
  }

  get settings(): AuthSettings {
    return this.#settings
  }

  /**
   * `twoFactorProviders`, when given, names the two-factor providers a user has
   * turned on (story 032): with any, a correct password stops short of a session
   * and the caller asks for a code.
   */
  async login(
    login: string,
    password: string,
    ipAddress?: string,
    twoFactorProviders?: (user: UserRow) => Promise<string[]>,
  ): Promise<LoginResult> {
    return withMinimumDuration(120, async () => {
      const user = await this.#store.findUserByLogin(login)
      if (!user) {
        // Verify against a throwaway hash so an unknown user costs the same.
        await verifyPassword(password, await DUMMY_HASH_PROMISE)
        return { status: 'invalid' } as const
      }
      // Before the password, as ASP.NET Identity's PreSignInCheck does it. After
      // it, the two answers differ by whether the password was right — so once an
      // attacker has tripped the lockout themselves, guessing on is free and the
      // status code tells them when they have found it. The throwaway verify keeps
      // this path costing what the others cost.
      if (user.isLockedOut) {
        await verifyPassword(password, await DUMMY_HASH_PROMISE)
        return { status: 'notAllowed', reason: 'lockedOut', user } as const
      }
      if (
        !(await verifyPassword(password, user.passwordHash, {
          passwordConfig: user.passwordConfig,
        }))
      ) {
        const attempts = await this.#store.recordLoginFailure(user.id)
        const lockedOut =
          this.#settings.maxFailedLoginAttempts > 0 &&
          attempts >= this.#settings.maxFailedLoginAttempts
        if (lockedOut) await this.#store.lockOut(user.id)
        return { status: 'invalid', user, lockedOut } as const
      }
      // `isApproved` stays behind the password on purpose: it is not a state an
      // attacker can induce, so answering it only to whoever knows the password
      // discloses strictly less than checking it up front.
      if (!user.isApproved) return { status: 'notAllowed', reason: 'notApproved', user } as const
      // An imported Umbraco hash is replaced now the password is known to match it.
      if (!isNativeHash(user.passwordHash))
        await this.#store.rehashPassword(
          user.id,
          await hashPassword(password),
          passwordConfigJson(),
        )

      const providers = (await twoFactorProviders?.(user)) ?? []
      if (providers.length > 0) return { status: 'twoFactorRequired', providers, user } as const

      const sessionId = crypto.randomUUID()
      await this.#store.recordLoginSuccess(user.id, sessionId, ipAddress, 'password')
      return { status: 'success', user, sessionId } as const
    })
  }

  /**
   * A wrong second factor counts as a wrong password does, towards lockout, so a
   * stolen password cannot be followed by guessing codes for free.
   */
  async twoFactorFailed(login: string): Promise<{ lockedOut: boolean }> {
    const user = await this.#store.findUserByLogin(login)
    if (!user) return { lockedOut: false }
    const attempts = await this.#store.recordLoginFailure(user.id)
    const lockedOut =
      this.#settings.maxFailedLoginAttempts > 0 && attempts >= this.#settings.maxFailedLoginAttempts
    if (lockedOut) await this.#store.lockOut(user.id)
    return { lockedOut }
  }

  /**
   * Signs a user in whom an external identity provider has vouched for (story
   * 031): no password, but the same refusals a password sign-in has — locked out
   * or not approved — and the same session afterwards.
   */
  async signInExternally(
    login: string,
    ipAddress?: string,
    signedInWith?: SignedInWith,
  ): Promise<
    | { status: 'success'; user: UserRow; sessionId: string }
    | { status: 'notAllowed'; reason: 'lockedOut' | 'notApproved' | 'unknown' }
  > {
    const user = await this.#store.findUserByLogin(login)
    if (!user) return { status: 'notAllowed', reason: 'unknown' }
    if (user.isLockedOut) return { status: 'notAllowed', reason: 'lockedOut' }
    if (!user.isApproved) return { status: 'notAllowed', reason: 'notApproved' }
    const sessionId = crypto.randomUUID()
    await this.#store.recordLoginSuccess(user.id, sessionId, ipAddress, signedInWith)
    return { status: 'success', user, sessionId }
  }

  async refresh(refreshToken: string, clientId: string): Promise<TokenResult> {
    const existing = await this.#store.findToken(refreshToken, 'refresh')
    if (!existing)
      return { ok: false, error: 'invalid_grant', description: 'Unknown refresh token.' }
    if (existing.revokedAt) {
      // Reuse of a rotated token means the chain is compromised.
      await this.#store.endSession(existing.sessionId)
      return { ok: false, error: 'invalid_grant', description: 'Refresh token has been revoked.' }
    }
    if (existing.expiresAt.getTime() < Date.now()) {
      return { ok: false, error: 'invalid_grant', description: 'Refresh token has expired.' }
    }
    if (existing.clientId !== clientId) {
      return { ok: false, error: 'invalid_client', description: 'Client mismatch.' }
    }
    const session = await this.#store.findSession(existing.sessionId)
    if (!session) return { ok: false, error: 'invalid_grant', description: 'Session has ended.' }

    await this.#store.revokeToken(existing.id)
    return {
      ok: true,
      grant: await this.#issue(
        existing.userId,
        existing.sessionId,
        clientId,
        existing.scope,
        existing.id,
      ),
    }
  }

  /**
   * The client-credentials grant for API users: a secret checked against the
   * user's credential yields an access token and no refresh token.
   */
  async clientCredentials(
    clientId: string,
    secret: string,
  ): Promise<
    | { ok: true; accessToken: string; expiresIn: number; issuedAt: number; user: UserRow }
    | { ok: false; error: TokenError; description: string }
  > {
    const credential = await this.#store.findClientCredential(clientId)
    const valid = credential
      ? (await verifyPassword(secret, credential.secretHash)) ||
        (credential.oldSecretHash !== undefined &&
          (await verifyPassword(secret, credential.oldSecretHash)))
      : false
    const user = credential && valid ? await this.#store.findUserById(credential.userId) : undefined
    if (user?.kind !== 'Api' || user.isLockedOut || !user.isApproved)
      return { ok: false, error: 'invalid_client', description: 'Invalid client credentials.' }
    const sessionId = crypto.randomUUID()
    await this.#store.recordLoginSuccess(user.id, sessionId)
    await this.#store.touchClientCredential(clientId)
    const accessToken = generateToken()
    const now = Date.now()
    await this.#store.createToken({
      token: accessToken,
      type: 'access',
      userId: user.id,
      sessionId,
      clientId,
      scope: DEFAULT_SCOPE,
      expiresAt: new Date(now + this.#settings.accessTokenSeconds * 1000),
    })
    return {
      ok: true,
      accessToken,
      expiresIn: this.#settings.accessTokenSeconds,
      issuedAt: Math.floor(now / 1000),
      user,
    }
  }

  /**
   * Resolves a reference access token to an identity, or undefined. A session
   * viewing as groups (story 314) resolves to theirs until the view ends.
   */
  async resolveAccessToken(
    accessToken: string,
    now = new Date(),
  ): Promise<ResolvedIdentity | undefined> {
    const token = await this.#store.findToken(accessToken, 'access')
    if (!token || token.revokedAt || token.expiresAt.getTime() < now.getTime()) return undefined
    // An agent's token reaches its MCP endpoint and nothing else (story 643).
    if (agentClientOf(token.clientId) !== undefined) return undefined
    const session = await this.#store.findSession(token.sessionId)
    const user = session && (await this.#activeUser(token.userId))
    if (!session || !user) return undefined
    const provider = exchangeProviderOf(token.clientId)
    const actor = provider ? await this.#store.devices.exchangeActor(token.sessionId) : undefined
    const through = {
      ...(provider
        ? {
            exchangedThrough: provider,
            ...(actor ? { exchangedActor: actor } : {}),
            ...(token.scope === APPLY_CHANGES_SCOPE ? { exchangedForApplying: true as const } : {}),
          }
        : {}),
      ...(user.kind === 'Api' ? { viaClient: token.clientId } : {}),
    }
    return { ...(await this.#identityIn(session, user, token.sessionId, now)), ...through }
  }

  /** Who a browser's session is, while it is used often enough to last. */
  async resolveBrowserSession(
    sessionId: string,
    now = new Date(),
  ): Promise<ResolvedIdentity | undefined> {
    const session = await this.#liveSession(sessionId, now)
    const user = session && (await this.#activeUser(session.userId))
    return session && user ? this.#identityIn(session, user, sessionId, now) : undefined
  }

  /** Counts a browser's session as used; whether that was written, as it is at most once a minute. */
  async sessionUsed(sessionId: string, now = new Date()): Promise<boolean> {
    const session = await this.#liveSession(sessionId, now)
    if (!session || now.getTime() - session.usedAt.getTime() < SESSION_TOUCH_MS) return false
    await this.#store.touchSession(sessionId, now)
    return true
  }

  async #liveSession(sessionId: string, now = new Date()): Promise<SessionRow | undefined> {
    const session = await this.#store.findSession(sessionId)
    const lasts = this.#settings.sessionSeconds * 1000 + SESSION_TOUCH_MS
    return session && now.getTime() - session.usedAt.getTime() < lasts ? session : undefined
  }

  /** The person in a session, or the groups it views as while that lasts. */
  async #identityIn(
    session: SessionRow,
    user: UserRow,
    sessionId: string,
    now: Date,
  ): Promise<ResolvedIdentity> {
    const own = await this.#store.loadAuthorization(user.id)
    const { view } = session
    if (!view || view.until.getTime() <= now.getTime() || !own.isAdmin)
      return { ...identityFrom(user, own), sessionId }
    const theirs = await this.#store.loadGroupAuthorization(view.groupKeys)
    return {
      ...identityFrom(user, theirs),
      sessionId,
      viewingAs: { groups: groupsOf(theirs), until: view.until },
    }
  }

  /** A live browser session's user, while they may still sign in; reading it extends nothing. */
  async resolveActiveSession(sessionId: string): Promise<{ userId: number } | undefined> {
    const session = await this.#liveSession(sessionId)
    const user = session && (await this.#activeUser(session.userId))
    return user ? { userId: user.id } : undefined
  }

  /** How a live browser session was signed in, where that is known; reading it extends nothing. */
  async signedInWith(sessionId: string): Promise<SignedInWith | undefined> {
    return (await this.#liveSession(sessionId))?.signedInWith
  }

  /**
   * Who a user is and what they may do now, outside any session: for a
   * credential that acts for them, such as a preview token. Undefined once they
   * are locked out or not approved.
   */
  async identityOf(userId: number): Promise<Omit<ResolvedIdentity, 'sessionId'> | undefined> {
    const user = await this.#activeUser(userId)
    return user && identityFrom(user, await this.#store.loadAuthorization(user.id))
  }

  async #activeUser(userId: number): Promise<UserRow | undefined> {
    const user = await this.#store.findUserById(userId)
    return user && !user.isLockedOut && user.isApproved ? user : undefined
  }

  /**
   * Turns a session to the given groups' rights for an hour (story 314), for an
   * administrator in their own right only, whatever the session views as now.
   */
  async startViewing(
    sessionId: string,
    groupKeys: readonly string[],
    now = new Date(),
  ): Promise<ViewingAs | 'refused' | 'no-groups'> {
    const session = await this.#store.findSession(sessionId)
    const user = session && (await this.#activeUser(session.userId))
    if (!user || !(await this.#store.loadAuthorization(user.id)).isAdmin) return 'refused'
    const groups = await this.#store.loadGroupAuthorization(groupKeys)
    if (groups.groupKeys.length === 0) return 'no-groups'
    const until = new Date(now.getTime() + VIEW_AS_MS)
    await this.#store.setSessionView(sessionId, { groupKeys: groups.groupKeys, until })
    return { groups: groupsOf(groups), until }
  }

  /** Turns a session back to its user's own rights; answers what it was viewing as, if anything. */
  async stopViewing(sessionId: string, now = new Date()): Promise<ViewingAs | undefined> {
    const view = (await this.#store.findSession(sessionId))?.view
    await this.#store.setSessionView(sessionId, undefined)
    if (!view || view.until.getTime() <= now.getTime()) return undefined
    return {
      groups: groupsOf(await this.#store.loadGroupAuthorization(view.groupKeys)),
      until: view.until,
    }
  }

  /** Ends the session, and returns whose it was while it was still open. */
  async signOut(sessionId: string): Promise<UserRow | undefined> {
    const session = await this.#store.findSession(sessionId)
    const user = session ? await this.#store.findUserById(session.userId) : undefined
    await this.#store.endSession(sessionId)
    return user
  }

  async revokeAccessToken(accessToken: string): Promise<UserRow | undefined> {
    const token = await this.#store.findToken(accessToken, 'access')
    if (!token) return undefined
    return this.signOut(token.sessionId)
  }

  /** Starts a device sign-in (RFC 8628): the codes, and how often the client may poll. */
  async startDeviceAuthorization(
    clientId: string,
    clientName: string | null,
  ): Promise<{ deviceCode: string; userCode: string; expiresIn: number; interval: number }> {
    const created = await this.#store.devices.create({ clientId, clientName, scope: DEFAULT_SCOPE })
    return {
      deviceCode: created.deviceCode,
      userCode: created.userCode,
      expiresIn: DEVICE_CODE_SECONDS,
      interval: DEVICE_POLL_SECONDS,
    }
  }

  /** A device sign-in waiting for a person, by the code they typed; undefined once it is not. */
  async pendingDevice(userCode: string): Promise<DeviceAuthorizationRow | undefined> {
    const row = await this.#store.devices.byUserCode(userCode)
    if (row?.status !== 'pending' || row.expiresAt.getTime() < Date.now()) return undefined
    return row
  }

  /** Approves or denies a waiting device sign-in for the signed-in person. */
  async decideDevice(userCode: string, userId: number, approve: boolean): Promise<boolean> {
    const row = await this.pendingDevice(userCode)
    return row ? this.#store.devices.decide(row.id, userId, approve) : false
  }

  /**
   * The device's poll: pending until a person decides, then the tokens, once.
   * Polling faster than the interval answers `slow_down` and lengthens it, as
   * RFC 8628 says.
   */
  async pollDevice(
    deviceCode: string,
    clientId: string,
  ): Promise<TokenResult & { user?: UserRow }> {
    const row = await this.#store.devices.byDeviceCode(deviceCode)
    if (!row || row.clientId !== clientId)
      return { ok: false, error: 'invalid_grant', description: 'Unknown device code.' }
    if (row.status === 'denied')
      return { ok: false, error: 'access_denied', description: 'The sign-in was declined.' }
    if (row.status === 'issued')
      return { ok: false, error: 'invalid_grant', description: 'This device code has been used.' }
    if (row.expiresAt.getTime() < Date.now())
      return { ok: false, error: 'expired_token', description: 'The device code has expired.' }
    if (row.status === 'pending') {
      const tooSoon =
        row.lastPolledAt !== undefined &&
        Date.now() - row.lastPolledAt.getTime() < row.intervalSeconds * 1000
      await this.#store.devices.polled(row.id, row.intervalSeconds + (tooSoon ? 5 : 0))
      return tooSoon
        ? { ok: false, error: 'slow_down', description: 'Poll less often.' }
        : { ok: false, error: 'authorization_pending', description: 'Waiting for approval.' }
    }
    const user = row.userId === null ? undefined : await this.#store.findUserById(row.userId)
    if (!user || user.isLockedOut || !user.isApproved)
      return { ok: false, error: 'access_denied', description: 'This account cannot sign in.' }
    const sessionId = crypto.randomUUID()
    if (!(await this.#store.devices.issued(row.id, sessionId)))
      return { ok: false, error: 'invalid_grant', description: 'This device code has been used.' }
    await this.#store.recordLoginSuccess(user.id, sessionId)
    return { ok: true, grant: await this.#issue(user.id, sessionId, clientId, row.scope), user }
  }

  /**
   * Signs a user in for a token exchanged through a provider (story 364): the
   * same refusals as any sign-in, then a signed-in device of its own with an
   * access token and no refresh token, so it ends when the token does.
   */
  async signInByExchange(
    login: string,
    provider: { id: string; name: string },
    seconds: number,
    ipAddress?: string,
    actor?: { id: string; name: string | null },
    forApplying = false,
  ): Promise<
    | { status: 'success'; user: UserRow; accessToken: string; expiresIn: number }
    | { status: 'notAllowed'; reason: 'lockedOut' | 'notApproved' | 'unknown' }
  > {
    const user = await this.#store.findUserByLogin(login)
    if (!user) return { status: 'notAllowed', reason: 'unknown' }
    if (user.isLockedOut) return { status: 'notAllowed', reason: 'lockedOut' }
    if (!user.isApproved) return { status: 'notAllowed', reason: 'notApproved' }
    const sessionId = crypto.randomUUID()
    const clientId = `${EXCHANGE_CLIENT_PREFIX}${provider.id}`
    const expiresAt = new Date(Date.now() + seconds * 1000)
    await this.#store.recordLoginSuccess(user.id, sessionId, ipAddress)
    await this.#store.devices.signedInByExchange({
      clientId,
      clientName: `Signed in through ${provider.name}${actor ? `, by ${actor.name ?? actor.id}` : ''}`,
      userId: user.id,
      sessionId,
      expiresAt,
      actor,
    })
    const accessToken = generateToken()
    await this.#store.createToken({
      token: accessToken,
      type: 'access',
      userId: user.id,
      sessionId,
      clientId,
      scope: forApplying ? APPLY_CHANGES_SCOPE : '',
      expiresAt,
    })
    return { status: 'success', user, accessToken, expiresIn: seconds }
  }

  /** Registers an agent (RFC 7591): its name, and the addresses it may be sent back to. */
  async registerAgent(
    name: string,
    redirectUris: readonly string[],
  ): Promise<{ ok: true; clientId: string } | { ok: false; error: string; description: string }> {
    const trimmed = name.trim().slice(0, 100)
    if (!trimmed)
      return { ok: false, error: 'invalid_client_metadata', description: 'Give a client_name.' }
    if (
      redirectUris.length === 0 ||
      redirectUris.length > 10 ||
      !redirectUris.every(redirectAllowed)
    )
      return {
        ok: false,
        error: 'invalid_redirect_uri',
        description: 'Each redirect_uri is https, or http on localhost.',
      }
    const client = await this.#store.agents.register(trimmed, redirectUris)
    return { ok: true, clientId: client.clientId }
  }

  /** An agent's request to sign in: the id the person's approval page reads, or why it is refused. */
  async startAgentAuthorization(params: {
    clientId: string
    redirectUri: string
    state: string | null
    codeChallenge: string
    codeChallengeMethod: string
    responseType: string
  }): Promise<
    | { ok: true; requestId: string }
    | { ok: false; error: string; description: string; redirect: boolean }
  > {
    const client = await this.#store.agents.client(params.clientId)
    if (!client?.redirectUris.includes(params.redirectUri))
      return {
        ok: false,
        error: 'invalid_request',
        description: 'Unknown client, or an address it did not register.',
        redirect: false,
      }
    const refuse = (error: string, description: string) => ({
      ok: false as const,
      error,
      description,
      redirect: true,
    })
    if (params.responseType !== 'code')
      return refuse('unsupported_response_type', 'Only response_type=code.')
    if (
      params.codeChallengeMethod !== 'S256' ||
      !/^[A-Za-z0-9_-]{43,128}$/.test(params.codeChallenge)
    )
      return refuse(
        'invalid_request',
        'A code_challenge with code_challenge_method=S256 is needed.',
      )
    const requestId = await this.#store.agents.request(params)
    return { ok: true, requestId }
  }

  /** A sign-in waiting for the person: the agent's name and where it goes back to. */
  async pendingAgent(
    requestId: string,
  ): Promise<{ name: string; returnsTo: string; expiresAt: Date } | undefined> {
    const row = await this.#store.agents.byRequest(requestId)
    if (row?.status !== 'pending' || row.expiresAt.getTime() < Date.now()) return undefined
    const client = await this.#store.agents.client(row.clientId)
    if (!client) return undefined
    return { name: client.name, returnsTo: new URL(row.redirectUri).host, expiresAt: row.expiresAt }
  }

  /** Where a waiting sign-in's agent goes back to, which its approval page may reach. */
  async agentOrigin(requestId: string): Promise<string | undefined> {
    const row = await this.#store.agents.byRequest(requestId)
    return row?.status === 'pending' ? new URL(row.redirectUri).origin : undefined
  }

  /**
   * The person's answer: the address the agent goes back to, with its code when
   * allowed or `access_denied` when not; undefined once it is not waiting.
   */
  async decideAgent(
    requestId: string,
    userId: number,
    decision: { allow: true; toolSet: AgentToolSet } | { allow: false },
  ): Promise<string | undefined> {
    const row = await this.#store.agents.byRequest(requestId)
    if (row?.status !== 'pending' || row.expiresAt.getTime() < Date.now()) return undefined
    const code = await this.#store.agents.decide(row.id, userId, decision)
    if (code === false) return undefined
    const back = new URL(row.redirectUri)
    if (code) back.searchParams.set('code', code)
    else back.searchParams.set('error', 'access_denied')
    if (row.state !== null) back.searchParams.set('state', row.state)
    return back.toString()
  }

  /** An agent's code, its verifier shown, for tokens acting as the person who allowed it. */
  async exchangeAgentCode(params: {
    code: string
    clientId: string
    redirectUri: string
    codeVerifier: string
  }): Promise<TokenResult & { user?: UserRow; agent?: ResolvedAgent }> {
    const bad = (description: string) => ({
      ok: false as const,
      error: 'invalid_grant' as const,
      description,
    })
    const row = await this.#store.agents.byCode(params.code)
    if (!row || row.clientId !== params.clientId || row.redirectUri !== params.redirectUri)
      return bad('Unknown code.')
    if (row.status !== 'approved' || row.expiresAt.getTime() < Date.now())
      return bad('That code has been used or has expired.')
    if (!timingSafeEqual(deriveChallenge(params.codeVerifier), row.codeChallenge))
      return bad('The code_verifier does not match.')
    const client = await this.#store.agents.client(row.clientId)
    const user = row.userId === null ? undefined : await this.#store.findUserById(row.userId)
    if (!client || !user || user.isLockedOut || !user.isApproved || !row.toolSet)
      return { ok: false, error: 'access_denied', description: 'This account cannot sign in.' }
    if (!(await this.#store.agents.issued(row.id))) return bad('That code has been used.')
    const sessionId = crypto.randomUUID()
    const clientId = `${AGENT_CLIENT_PREFIX}${row.clientId}`
    const scope = agentScope(row.toolSet)
    await this.#store.recordLoginSuccess(user.id, sessionId)
    await this.#store.devices.signedInByExchange({
      clientId,
      clientName: client.name,
      userId: user.id,
      sessionId,
      expiresAt: new Date(Date.now() + this.#settings.refreshTokenSeconds * 1000),
      scope,
    })
    return {
      ok: true,
      grant: await this.#issue(user.id, sessionId, clientId, scope),
      user,
      agent: { clientId: row.clientId, name: client.name, toolSet: row.toolSet },
    }
  }

  /** Who an agent's token acts as, and the agent; undefined for any other token. */
  async resolveAgentToken(
    accessToken: string,
    now = new Date(),
  ): Promise<(ResolvedIdentity & { agent: ResolvedAgent }) | undefined> {
    const token = await this.#store.findToken(accessToken, 'access')
    if (!token || token.revokedAt || token.expiresAt.getTime() < now.getTime()) return undefined
    const registered = agentClientOf(token.clientId)
    const toolSet = setOfScope(token.scope)
    if (registered === undefined || !toolSet) return undefined
    const session = await this.#store.findSession(token.sessionId)
    const user = session && (await this.#activeUser(token.userId))
    const client = await this.#store.agents.client(registered)
    if (!session || !user || !client) return undefined
    return {
      ...(await this.#identityIn(session, user, token.sessionId, now)),
      agent: { clientId: registered, name: client.name, toolSet },
    }
  }

  /** The devices signed in as this user. */
  signedInDevices(userId: number): Promise<SignedInDevice[]> {
    return this.#store.devices.signedIn(userId)
  }

  /** Signs a device out, ending its session; false when it is not this user's. */
  async revokeDevice(id: number, userId: number): Promise<boolean> {
    const row = await this.#store.devices.byId(id)
    if (!row || row.userId !== userId || !row.sessionId) return false
    await this.#store.endSession(row.sessionId)
    return true
  }

  async #issue(
    userId: number,
    sessionId: string,
    clientId: string,
    scope: string,
    parentId?: number,
  ): Promise<TokenGrant> {
    const accessToken = generateToken()
    const refreshToken = generateToken()
    const now = Date.now()
    await this.#store.createToken({
      token: accessToken,
      type: 'access',
      userId,
      sessionId,
      clientId,
      scope,
      expiresAt: new Date(now + this.#settings.accessTokenSeconds * 1000),
      parentId,
    })
    await this.#store.createToken({
      token: refreshToken,
      type: 'refresh',
      userId,
      sessionId,
      clientId,
      scope,
      expiresAt: new Date(now + this.#settings.refreshTokenSeconds * 1000),
      parentId,
    })
    return {
      accessToken,
      refreshToken,
      expiresIn: this.#settings.accessTokenSeconds,
      issuedAt: Math.floor(now / 1000),
      sessionId,
      userId,
    }
  }
}

export { passwordConfigJson }
