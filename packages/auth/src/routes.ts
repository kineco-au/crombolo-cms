/**
 * HTTP surface for back-office security.
 *
 * These endpoints live on Umbraco's BackOfficeController, which is excluded from
 * the OpenAPI document, so they are matched by path rather than through the
 * contract-first router.
 */
import {
  localReturnUrl,
  MANAGEMENT_API_PATH,
  problemDetails,
  problemResponse,
} from '@crombolo/core'
import { AGENT_TOOL_SETS, type AgentToolSet, agentClientOf, setOfScope } from './agents.ts'
import {
  type CookieOptions,
  cookieNames,
  expireCookie,
  readCookie,
  serializeCookie,
} from './cookies.ts'
import { REMOTE_CLIENT_ID } from './device.ts'
import { isSafeMethod, isSameOrigin } from './origin.ts'
import type { AuthService } from './service.ts'
import { DEFAULT_SCOPE } from './service.ts'
import { readShortLived, signShortLived } from './short-lived.ts'
import type { UserRow } from './store.ts'

/** How long a sign-in waits for its two-factor code. */
const TWO_FACTOR_PENDING_SECONDS = 5 * 60

export const SECURITY_PREFIX = `${MANAGEMENT_API_PATH}/security/back-office`

/** RFC 8628's grant type. */
export const DEVICE_CODE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'

export interface AuthRouteOptions {
  backOfficePath: string
  service: AuthService
  cookies: CookieOptions
  /** The site's public address, which a request's `Origin` may name behind a proxy. */
  applicationUrl?: string
  /** False refuses the password sign-in and its two-factor step, not merely hides the form. */
  allowLocalLogin?: boolean
  /** The sets an agent may be allowed (story 643), as the remote's access allows; none, no agent. */
  agentToolSets?: () => readonly AgentToolSet[]
  /** Told about every sign-in, failed sign-in and sign-out, for the audit log. */
  onAudit?: (event: AuthAuditEvent, request: Request) => Promise<void>
  /** The identity providers the sign-in page offers, and where each one's sign-in starts. */
  providers?: () => readonly SignInProvider[]
  /** Two-factor sign-in (story 032): who has a provider on, and whether a code is theirs. */
  twoFactor?: {
    providersFor(userKey: string): Promise<string[]>
    verify(userKey: string, provider: string, code: string): Promise<boolean>
    /** The key the pending cookie is signed with. */
    secret(): Promise<string>
  }
}

export interface SignInProvider {
  id: string
  name: string
  startUrl(returnUrl: string): string
}

export interface AuthAuditEvent {
  action: 'SignIn' | 'SignInFailed' | 'LockedOut' | 'SignOut'
  /** Absent when the login named nobody. */
  user?: Pick<UserRow, 'key' | 'userName'>
  /** The login that was tried, for a failure that names nobody. */
  login?: string
  detail?: string
}

export interface AuthRoutes {
  /** Handles a security endpoint, or returns undefined when the path is not one. */
  handle(request: Request, pathname: string): Promise<Response | undefined>
}

/**
 * An OAuth error response. A 400 or 401 carrying a JSON `error` member is
 * definitive: the client stops retrying. Any other shape is treated as transient
 * and retried, which leaves the editor hanging.
 */
function oauthError(error: string, description: string, status = 400): Response {
  return Response.json({ error, error_description: description }, { status })
}

export function createAuthRoutes(options: AuthRouteOptions): AuthRoutes {
  // The contract's path, not the backoffice's: these are Management API
  // operations and the client calls them there wherever the editor is mounted.
  const prefix = SECURITY_PREFIX
  const names = cookieNames(options.cookies)
  const secure = options.cookies.securePrefix
  const { service } = options
  const audit = (event: AuthAuditEvent, request: Request) =>
    options.onAudit?.(event, request) ?? Promise.resolve()

  function sessionCookie(sessionId: string, maxAgeSeconds: number): string {
    return serializeCookie({ name: names.session, value: sessionId, secure, maxAgeSeconds })
  }

  function clearedCookies(): string[] {
    return [
      expireCookie(names.accessToken, secure),
      expireCookie(names.refreshToken, secure),
      expireCookie(names.session, secure),
    ]
  }

  /**
   * Where a back office loaded before this release goes to sign in: it starts over, and what
   * loads then signs in by its session.
   */
  const startOver = () =>
    new Response(null, { status: 302, headers: { location: options.backOfficePath } })

  /** Says the session is in use, as a person choosing to stay signed in does. */
  async function handleKeepAlive(request: Request): Promise<Response> {
    const sessionId = readCookie(request, names.session)
    if (!sessionId || !(await service.resolveActiveSession(sessionId))) return signInFirst()
    await service.sessionUsed(sessionId)
    return new Response(null, {
      status: 200,
      headers: { 'set-cookie': sessionCookie(sessionId, service.settings.sessionSeconds) },
    })
  }

  async function handleToken(request: Request): Promise<Response> {
    const form = new URLSearchParams(await request.text())
    const grantType = form.get('grant_type') ?? ''
    const clientId = form.get('client_id') ?? ''

    // API users: a machine client presents its own id and secret and gets a bearer token back
    if (grantType === 'client_credentials') {
      const issued = await service.clientCredentials(clientId, form.get('client_secret') ?? '')
      if (!issued.ok) {
        await audit(
          { action: 'SignInFailed', login: clientId, detail: 'Client credentials refused' },
          request,
        )
        return oauthError(issued.error, issued.description, 401)
      }
      await audit({ action: 'SignIn', user: issued.user, detail: 'Client credentials' }, request)
      return Response.json({
        access_token: issued.accessToken,
        token_type: 'Bearer',
        expires_in: issued.expiresIn,
        issued_at: issued.issuedAt,
        scope: DEFAULT_SCOPE,
      })
    }

    // The CLI (story 107): tokens in the body, as a client with no cookie jar needs.
    if (clientId === REMOTE_CLIENT_ID) {
      const result =
        grantType === DEVICE_CODE_GRANT
          ? await service.pollDevice(form.get('device_code') ?? '', clientId)
          : grantType === 'refresh_token'
            ? await service.refresh(form.get('refresh_token') ?? '', clientId)
            : {
                ok: false as const,
                error: 'unsupported_grant_type' as const,
                description: `Unsupported grant_type '${grantType}'.`,
              }
      if (!result.ok) return oauthError(result.error, result.description, 400)
      const signedIn = (result as { user?: UserRow }).user
      if (grantType === DEVICE_CODE_GRANT && signedIn)
        await audit({ action: 'SignIn', user: signedIn, detail: 'Device sign-in' }, request)
      return Response.json({
        access_token: result.grant.accessToken,
        refresh_token: result.grant.refreshToken,
        token_type: 'Bearer',
        expires_in: result.grant.expiresIn,
        issued_at: result.grant.issuedAt,
        scope: DEFAULT_SCOPE,
      })
    }

    return oauthError('invalid_client', `Unknown client '${clientId}'.`)
  }

  async function handleLogin(request: Request): Promise<Response> {
    let body: { username?: unknown; password?: unknown }
    try {
      body = (await request.json()) as typeof body
    } catch {
      return problemResponse(
        problemDetails({ title: 'Invalid request', status: 400, detail: 'Expected a JSON body.' }),
      )
    }
    const username = typeof body.username === 'string' ? body.username : ''
    const password = typeof body.password === 'string' ? body.password : ''
    if (!username || !password) {
      return problemResponse(
        problemDetails({
          title: 'Invalid request',
          status: 400,
          detail: 'username and password are required.',
        }),
      )
    }

    const result = await service.login(
      username,
      password,
      request.headers.get('x-forwarded-for') ?? undefined,
      options.twoFactor
        ? async (user) => (await options.twoFactor?.providersFor(user.key)) ?? []
        : undefined,
    )

    if (result.status === 'success') await audit({ action: 'SignIn', user: result.user }, request)
    else if (result.status === 'invalid') {
      await audit(
        result.user
          ? { action: 'SignInFailed', user: result.user, detail: 'Wrong password' }
          : { action: 'SignInFailed', login: username, detail: 'No such user' },
        request,
      )
      if (result.lockedOut && result.user)
        await audit(
          { action: 'LockedOut', user: result.user, detail: 'Too many failed attempts' },
          request,
        )
    } else if (result.status === 'notAllowed')
      await audit(
        {
          action: 'SignInFailed',
          ...(result.user ? { user: result.user } : { login: username }),
          detail: result.reason === 'notApproved' ? 'Account disabled' : 'Account locked',
        },
        request,
      )

    // Status codes the login UI branches on: 401 invalid, 402 needs 2FA,
    // 403 locked or not approved.
    if (result.status === 'invalid') {
      return problemResponse(
        problemDetails({
          title: 'Invalid credentials',
          status: 401,
          operationStatus: 'InvalidCredentials',
        }),
      )
    }
    if (result.status === 'notAllowed') {
      return problemResponse(
        problemDetails({ title: 'Login not allowed', status: 403, operationStatus: result.reason }),
      )
    }
    if (result.status === 'twoFactorRequired' && options.twoFactor) {
      // The password was right; the session waits for the code. The pending
      // cookie names who is part-way in, for five minutes.
      const pending = await signShortLived(
        await options.twoFactor.secret(),
        { sub: result.user.key, login: result.user.login },
        TWO_FACTOR_PENDING_SECONDS,
      )
      return Response.json(
        { twoFactorLoginView: null, enabledTwoFactorProviderNames: result.providers },
        {
          status: 402,
          headers: {
            'set-cookie': serializeCookie({
              name: names.twoFactorPending,
              value: pending,
              secure,
              maxAgeSeconds: TWO_FACTOR_PENDING_SECONDS,
            }),
          },
        },
      )
    }
    if (result.status === 'twoFactorRequired')
      return oauthError('server_error', 'Two-factor sign-in is not set up.', 500)

    return new Response(null, {
      status: 200,
      headers: {
        'set-cookie': sessionCookie(result.sessionId, service.settings.sessionSeconds),
      },
    })
  }

  /** The second step of a sign-in: the code, against the pending cookie the password set. */
  async function handleVerifyTwoFactor(request: Request): Promise<Response> {
    const twoFactor = options.twoFactor
    if (!twoFactor)
      return problemResponse(
        problemDetails({ title: 'Two-factor sign-in is not set up', status: 400 }),
      )
    const pending = await readShortLived(
      await twoFactor.secret(),
      readCookie(request, names.twoFactorPending),
    )
    const userKey = typeof pending?.sub === 'string' ? pending.sub : undefined
    const login = typeof pending?.login === 'string' ? pending.login : undefined
    if (!userKey || !login)
      return problemResponse(
        problemDetails({
          title: 'Sign in again',
          status: 401,
          detail: 'The sign-in took too long. Enter your password again.',
        }),
      )
    const body = (await request.json().catch(() => ({}))) as { provider?: unknown; code?: unknown }
    const provider = typeof body.provider === 'string' ? body.provider : ''
    const code = typeof body.code === 'string' ? body.code.trim() : ''
    const ok = provider && code ? await twoFactor.verify(userKey, provider, code) : false
    if (!ok) {
      const { lockedOut } = await service.twoFactorFailed(login)
      await audit({ action: 'SignInFailed', login, detail: 'Wrong two-factor code' }, request)
      return problemResponse(
        problemDetails({
          title: lockedOut ? 'Login not allowed' : 'Invalid code',
          status: lockedOut ? 403 : 400,
          operationStatus: lockedOut ? 'lockedOut' : 'InvalidCode',
        }),
      )
    }
    const result = await service.signInExternally(
      login,
      request.headers.get('x-forwarded-for') ?? undefined,
      'password',
    )
    if (result.status !== 'success')
      return problemResponse(
        problemDetails({ title: 'Login not allowed', status: 403, operationStatus: result.reason }),
      )
    await audit({ action: 'SignIn', user: result.user, detail: 'With two-factor sign-in' }, request)
    const headers = new Headers()
    headers.append('set-cookie', sessionCookie(result.sessionId, service.settings.sessionSeconds))
    headers.append('set-cookie', expireCookie(names.twoFactorPending, secure))
    return new Response(null, { status: 200, headers })
  }

  async function handleSignOut(request: Request, url: URL): Promise<Response> {
    const sessionId = readCookie(request, names.session)
    const ended = sessionId ? await service.signOut(sessionId) : undefined
    if (ended) await audit({ action: 'SignOut', user: ended }, request)

    const location = `${url.origin}${options.backOfficePath}/logout`
    const response = new Response(null, { status: 302, headers: { location } })
    for (const cookie of clearedCookies()) response.headers.append('set-cookie', cookie)
    return response
  }

  /** RFC 8628's device authorization endpoint: the codes the CLI shows and polls with. */
  async function handleDeviceAuthorization(request: Request, url: URL): Promise<Response> {
    const form = new URLSearchParams(await request.text())
    if ((form.get('client_id') ?? '') !== REMOTE_CLIENT_ID)
      return oauthError('invalid_client', `Unknown client '${form.get('client_id') ?? ''}'.`, 401)
    const name = form.get('client_name')?.slice(0, 200) || null
    const started = await service.startDeviceAuthorization(REMOTE_CLIENT_ID, name)
    const verification = `${url.origin}${options.backOfficePath}/device`
    return Response.json({
      device_code: started.deviceCode,
      user_code: started.userCode,
      verification_uri: verification,
      verification_uri_complete: `${verification}?user_code=${encodeURIComponent(started.userCode)}`,
      expires_in: started.expiresIn,
      interval: started.interval,
    })
  }

  /** The signed-in back-office person, from the session cookie, or undefined. */
  async function sessionUser(request: Request): Promise<number | undefined> {
    const sessionId = readCookie(request, names.session)
    return sessionId ? (await service.resolveActiveSession(sessionId))?.userId : undefined
  }

  const signInFirst = () => problemResponse(problemDetails({ title: 'Sign in first', status: 401 }))

  /**
   * How the person signed in this time (story 809), for the dialog that asks them to again: only
   * while the session lasts, and only a way in that is still open.
   */
  async function handleSignedInWith(request: Request): Promise<Response> {
    const sessionId = readCookie(request, names.session)
    if (!sessionId || !(await service.resolveActiveSession(sessionId))) return signInFirst()
    const means = await service.signedInWith(sessionId)
    const provider = options.providers?.().find(({ id }) => means === `provider:${id}`)
    return Response.json(
      {
        password: means === 'password' && options.allowLocalLogin !== false,
        provider: provider ? { id: provider.id, name: provider.name } : null,
      },
      { headers: { 'cache-control': 'no-store' } },
    )
  }

  /**
   * Where the client's pop-up starts a provider's sign-in, as Umbraco's does: at the provider,
   * coming back to the page that tells the window which opened it.
   */
  function handleExternalLogin(url: URL): Response {
    const provider = options.providers?.().find(({ id }) => id === url.searchParams.get('provider'))
    if (!provider)
      return problemResponse(problemDetails({ title: 'No such sign-in provider', status: 404 }))
    const back = localReturnUrl(url.searchParams.get('returnUrl'))
    const lander = `${options.backOfficePath}/auth-callback`
    return new Response(null, {
      status: 303,
      headers: {
        location: provider.startUrl(
          back ? `${lander}?returnUrl=${encodeURIComponent(back)}` : lander,
        ),
        'cache-control': 'no-store',
      },
    })
  }

  /** What the approval page shows for a code, and its decision. */
  async function handleDevicePage(
    request: Request,
    url: URL,
    action: string,
  ): Promise<Response | undefined> {
    const userId = await sessionUser(request)
    if (!userId) return signInFirst()
    if (action === 'device/pending' && request.method === 'GET') {
      const pending = await service.pendingDevice(url.searchParams.get('user_code') ?? '')
      if (!pending)
        return problemResponse(
          problemDetails({
            title: 'That code is not waiting',
            status: 404,
            detail:
              'It may have expired or been used. Start the sign-in again from the command line.',
          }),
        )
      return Response.json({
        userCode: pending.userCode,
        clientName: pending.clientName,
        expiresAt: pending.expiresAt.toISOString(),
      })
    }
    if (action === 'device/decide' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as {
        userCode?: unknown
        approve?: unknown
      }
      const decided = await service.decideDevice(
        typeof body.userCode === 'string' ? body.userCode : '',
        userId,
        body.approve === true,
      )
      return decided
        ? new Response(null, { status: 204 })
        : problemResponse(problemDetails({ title: 'That code is not waiting', status: 404 }))
    }
    if (action === 'agent/pending' && request.method === 'GET') {
      const pending = await service.pendingAgent(url.searchParams.get('request') ?? '')
      const sets = options.agentToolSets?.() ?? []
      if (!pending || sets.length === 0)
        return problemResponse(
          problemDetails({
            title: 'That sign-in is not waiting',
            status: 404,
            detail: 'It may have expired or been answered. Start again from your agent.',
          }),
        )
      const person = await service.identityOf(userId)
      return Response.json({
        name: pending.name,
        returnsTo: pending.returnsTo,
        signedInAs: person?.user.userName ?? null,
        toolSets: sets,
        expiresAt: pending.expiresAt.toISOString(),
      })
    }
    if (action === 'agent/decide' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as {
        request?: unknown
        allow?: unknown
        toolSet?: unknown
      }
      const sets = options.agentToolSets?.() ?? []
      const toolSet = body.toolSet as AgentToolSet
      if (body.allow === true && !(AGENT_TOOL_SETS.includes(toolSet) && sets.includes(toolSet)))
        return problemResponse(problemDetails({ title: 'Choose what it can do', status: 400 }))
      const back = await service.decideAgent(
        typeof body.request === 'string' ? body.request : '',
        userId,
        body.allow === true ? { allow: true, toolSet } : { allow: false },
      )
      return back
        ? Response.json({ redirect: back })
        : problemResponse(problemDetails({ title: 'That sign-in is not waiting', status: 404 }))
    }
    if (action === 'devices' && request.method === 'GET') {
      const devices = await service.signedInDevices(userId)
      return Response.json(
        devices.map((device) => ({
          id: device.id,
          ...(agentClientOf(device.clientId) !== undefined
            ? { kind: 'agent', toolSet: setOfScope(device.scope) ?? null }
            : { kind: 'terminal' }),
          name: device.clientName,
          signedInAt: device.signedInAt.toISOString(),
          lastUsedAt: device.lastUsedAt?.toISOString() ?? null,
        })),
      )
    }
    const revoking = /^devices\/(\d+)$/.exec(action)
    if (revoking && request.method === 'DELETE') {
      return (await service.revokeDevice(Number(revoking[1]), userId))
        ? new Response(null, { status: 204 })
        : problemResponse(problemDetails({ title: 'No such device', status: 404 }))
    }
    return undefined
  }

  return {
    async handle(request, pathname) {
      if (!pathname.startsWith(`${prefix}/`)) return undefined
      const action = pathname.slice(prefix.length + 1)
      const url = new URL(request.url)
      // Every write here reads a cookie or sets one, so none may come from another origin.
      if (!isSafeMethod(request.method) && !isSameOrigin(request, options.applicationUrl))
        return new Response('Forbidden', { status: 403 })

      if (action === 'authorize' && request.method === 'GET') return startOver()
      if (action === 'token' && request.method === 'POST') return handleToken(request)
      if (
        options.allowLocalLogin === false &&
        (action === 'login' || action === 'verify-2fa') &&
        request.method === 'POST'
      )
        return problemResponse(
          problemDetails({
            title: 'Signing in with a password is turned off',
            status: 403,
            detail: 'This site signs people in through its identity provider.',
          }),
        )
      if (action === 'login' && request.method === 'POST') return handleLogin(request)
      if (action === 'keep-alive' && request.method === 'POST') return handleKeepAlive(request)
      if (action === 'signed-in-with' && request.method === 'GET')
        return handleSignedInWith(request)
      if (action === 'external-login' && request.method === 'GET') return handleExternalLogin(url)
      if (action === 'signout') return handleSignOut(request, url)
      if (action === 'verify-2fa' && request.method === 'POST')
        return handleVerifyTwoFactor(request)
      if (action === 'device' && request.method === 'POST')
        return handleDeviceAuthorization(request, url)
      if (
        action.startsWith('device/') ||
        action.startsWith('agent/') ||
        action === 'devices' ||
        action.startsWith('devices/')
      )
        return handleDevicePage(request, url, action)
      return undefined
    },
  }
}
