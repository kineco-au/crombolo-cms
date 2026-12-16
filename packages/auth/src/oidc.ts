/**
 * Signing in through an external identity provider (story 031): OpenID Connect,
 * authorization code with PKCE. Discovery, the redirect and the code exchange
 * are plain `fetch`; the ID token is verified with `jose` against the
 * provider's published keys — signature, issuer, audience, expiry and nonce.
 *
 * What the browser carries between leaving for the provider and coming back —
 * `state`, `nonce`, the PKCE verifier and where to return — is a short-lived
 * token signed with the site's own key, so nothing is stored server side.
 */
import { createRemoteJWKSet, type JWTPayload, jwtVerify, SignJWT } from 'jose'
import { deriveChallenge, generateToken } from './pkce.ts'

/** How a provider's claims are read. Each names a claim in the ID token. */
export interface OidcClaims {
  email: string
  name: string
  /** Where group or role values come from, for mapping onto groups. */
  groups?: string
  /** What names the person across tokens for other apps of the provider; `sub` when unset. */
  identity?: string
}

/** One provider, as a preset describes it. */
export interface OidcProviderOptions {
  /** The provider's id: what `external_login` records, and part of its URLs. */
  id: string
  /** What a sign-in button says: "Sign in with {name}". */
  name: string
  issuer: string
  clientId: string
  clientSecret?: string
  scopes: readonly string[]
  claims: OidcClaims
  /** The claim the account is linked by; `sub` when unset. */
  subject?: string
}

/** Who the provider says signed in. */
export interface OidcIdentity {
  /** The provider's stable id for the account: `sub`, or the claim the provider names. */
  subject: string
  email: string | undefined
  emailVerified: boolean
  name: string | undefined
  /** The values of the provider's groups claim, when it names one. */
  groups: string[]
  /** The value of the claim that names the person (story 364): `sub` unless the provider says. */
  identity: string | undefined
  claims: JWTPayload
  /** What the token endpoint gave besides the ID token (story 573). */
  tokens?: OidcTokens
}

/** An access token, with the refresh token, the ID token and its expiry when the provider sends them. */
export interface OidcTokens {
  access: string
  refresh?: string
  /** As sent: what `signOutUrl` gives back to the provider. */
  id?: string
  /** Seconds since the epoch. */
  expiresAt?: number
}

const tokensOf = (answer: {
  access_token?: unknown
  refresh_token?: unknown
  id_token?: unknown
  expires_in?: unknown
}): OidcTokens | undefined =>
  typeof answer.access_token === 'string' && answer.access_token
    ? {
        access: answer.access_token,
        ...(typeof answer.refresh_token === 'string' ? { refresh: answer.refresh_token } : {}),
        ...(typeof answer.id_token === 'string' ? { id: answer.id_token } : {}),
        ...(typeof answer.expires_in === 'number'
          ? { expiresAt: Math.floor(Date.now() / 1000) + answer.expires_in }
          : {}),
      }
    : undefined

interface Discovery {
  issuer: string
  authorization_endpoint: string
  token_endpoint: string
  jwks_uri: string
  end_session_endpoint?: string
}

/** What a sign-in carries while the browser is away at the provider. */
export interface OidcFlowState {
  provider: string
  state: string
  nonce: string
  verifier: string
  returnUrl: string
  /** Which of the provider's flows was started (story 191); its sign-in when absent. */
  flow?: string
}

const DISCOVERY_TTL_MS = 60 * 60 * 1000
const FLOW_SECONDS = 10 * 60

export class OidcError extends Error {}

/** The provider answered with an error of its own, for the flow that was started. */
export class OidcRefusal extends OidcError {
  constructor(
    message: string,
    readonly error: string,
    readonly description: string,
  ) {
    super(message)
  }
}

/** A claim's value; a list's first. */
export const claimValue = (claims: JWTPayload, name: string): unknown => {
  const value = claims[name]
  return Array.isArray(value) ? value[0] : value
}

const stringClaim = (claims: JWTPayload, name: string): string | undefined => {
  const value = claimValue(claims, name)
  return typeof value === 'string' && value ? value : undefined
}

const listClaim = (claims: JWTPayload, name: string | undefined): string[] => {
  if (!name) return []
  const value = claims[name]
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string')
  return typeof value === 'string' && value ? [value] : []
}

/** A provider's sign-in, from discovery to a verified identity. */
export class OidcClient {
  readonly options: OidcProviderOptions
  #discovery: { value: Discovery; at: number } | undefined
  #keys: ReturnType<typeof createRemoteJWKSet> | undefined

  constructor(options: OidcProviderOptions) {
    this.options = options
  }

  /** The provider's endpoints, from its discovery document, cached for an hour. */
  async discovery(): Promise<Discovery> {
    if (this.#discovery && Date.now() - this.#discovery.at < DISCOVERY_TTL_MS)
      return this.#discovery.value
    const url = `${this.options.issuer.replace(/\/$/, '')}/.well-known/openid-configuration`
    const response = await fetch(url, { headers: { accept: 'application/json' } })
    if (!response.ok)
      throw new OidcError(`${this.options.name} discovery failed: ${response.status} from ${url}`)
    const value = (await response.json()) as Discovery
    for (const field of ['authorization_endpoint', 'token_endpoint', 'jwks_uri'] as const)
      if (typeof value[field] !== 'string')
        throw new OidcError(`${this.options.name} discovery has no ${field}`)
    this.#discovery = { value, at: Date.now() }
    this.#keys = createRemoteJWKSet(new URL(value.jwks_uri))
    return value
  }

  /** A new flow: its state, nonce and PKCE verifier, and the URL to send the browser to. */
  async start(
    redirectUri: string,
    returnUrl: string,
    flowName?: string,
  ): Promise<{ url: string; flow: OidcFlowState }> {
    const { authorization_endpoint } = await this.discovery()
    const flow: OidcFlowState = {
      provider: this.options.id,
      state: generateToken(),
      nonce: generateToken(),
      verifier: generateToken(),
      returnUrl,
      ...(flowName ? { flow: flowName } : {}),
    }
    const url = new URL(authorization_endpoint)
    url.searchParams.set('response_type', 'code')
    url.searchParams.set('client_id', this.options.clientId)
    url.searchParams.set('redirect_uri', redirectUri)
    url.searchParams.set('scope', this.options.scopes.join(' '))
    url.searchParams.set('state', flow.state)
    url.searchParams.set('nonce', flow.nonce)
    url.searchParams.set('code_challenge', await deriveChallenge(flow.verifier))
    url.searchParams.set('code_challenge_method', 'S256')
    return { url: url.href, flow }
  }

  /**
   * Where to send the browser to end the provider's own session, if it says. Some ask for
   * the sign-in's ID token back.
   */
  async signOutUrl(returnTo: string, idToken?: string): Promise<string | undefined> {
    const { end_session_endpoint } = await this.discovery()
    if (typeof end_session_endpoint !== 'string') return undefined
    const url = new URL(end_session_endpoint)
    url.searchParams.set('client_id', this.options.clientId)
    url.searchParams.set('post_logout_redirect_uri', returnTo)
    if (idToken) url.searchParams.set('id_token_hint', idToken)
    return url.href
  }

  /**
   * The provider's answer, checked against the flow that started it, turned
   * into a verified identity. Throws `OidcError` with a reason fit to log.
   */
  async finish(callback: URL, flow: OidcFlowState, redirectUri: string): Promise<OidcIdentity> {
    if (callback.searchParams.get('state') !== flow.state)
      throw new OidcError('the sign-in came back with a state it did not start with')
    const error = callback.searchParams.get('error')
    if (error) {
      const description = callback.searchParams.get('error_description') ?? ''
      throw new OidcRefusal(
        `${this.options.name} refused the sign-in: ${description || error}`,
        error,
        description,
      )
    }
    const code = callback.searchParams.get('code')
    if (!code) throw new OidcError(`${this.options.name} sent no code`)

    const { token_endpoint } = await this.discovery()
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      client_id: this.options.clientId,
      code_verifier: flow.verifier,
    })
    if (this.options.clientSecret) body.set('client_secret', this.options.clientSecret)
    const response = await fetch(token_endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body,
    })
    if (!response.ok)
      throw new OidcError(`${this.options.name} would not exchange the code: ${response.status}`)
    const tokens = (await response.json()) as { id_token?: string; access_token?: unknown }
    if (!tokens.id_token) throw new OidcError(`${this.options.name} sent no ID token`)
    const identity = await this.verify(tokens.id_token, flow.nonce)
    const kept = tokensOf(tokens)
    return kept ? { ...identity, tokens: kept } : identity
  }

  /**
   * New tokens for a refresh token (story 573); a refresh token the provider does not
   * send again is kept. Throws `OidcError` when it is refused.
   */
  async refresh(refreshToken: string): Promise<OidcTokens> {
    const { token_endpoint } = await this.discovery()
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: this.options.clientId,
    })
    if (this.options.clientSecret) body.set('client_secret', this.options.clientSecret)
    const response = await fetch(token_endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body,
    })
    if (!response.ok)
      throw new OidcError(`${this.options.name} would not refresh the sign-in: ${response.status}`)
    const tokens = tokensOf(await response.json())
    if (!tokens) throw new OidcError(`${this.options.name} sent no access token`)
    return { refresh: refreshToken, ...tokens }
  }

  /** An ID token, verified: signed by the provider's keys, for us, current, and this flow's. */
  async verify(idToken: string, nonce: string): Promise<OidcIdentity> {
    const discovery = await this.discovery()
    const keys = this.#keys as ReturnType<typeof createRemoteJWKSet>
    let claims: JWTPayload
    try {
      ;({ payload: claims } = await jwtVerify(idToken, keys, {
        issuer: discovery.issuer ?? this.options.issuer,
        audience: this.options.clientId,
      }))
    } catch (error) {
      throw new OidcError(
        `the ID token from ${this.options.name} is not valid: ${(error as Error).message}`,
      )
    }
    if (claims.nonce !== nonce) throw new OidcError('the ID token was not issued for this sign-in')
    const subject = stringClaim(claims, this.options.subject ?? 'sub')
    if (!subject) throw new OidcError(`the ID token from ${this.options.name} names no subject`)
    const verified = claims.email_verified
    return {
      subject,
      email: stringClaim(claims, this.options.claims.email)?.toLowerCase(),
      emailVerified: verified === true || verified === 'true',
      name: stringClaim(claims, this.options.claims.name),
      groups: listClaim(claims, this.options.claims.groups),
      identity: stringClaim(claims, this.options.claims.identity ?? 'sub'),
      claims,
    }
  }
}

const secretKey = (secret: string) => new TextEncoder().encode(secret)

/** The flow, signed, for the cookie the browser carries to the provider and back. */
export async function signFlowState(secret: string, flow: OidcFlowState): Promise<string> {
  return new SignJWT({ ...flow })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${FLOW_SECONDS}s`)
    .sign(secretKey(secret))
}

/** The flow back from its cookie, or undefined when it is missing, altered or stale. */
export async function readFlowState(
  secret: string,
  value: string | undefined,
): Promise<OidcFlowState | undefined> {
  if (!value) return undefined
  try {
    const { payload } = await jwtVerify(value, secretKey(secret), { algorithms: ['HS256'] })
    const flow = payload as unknown as OidcFlowState
    for (const field of ['provider', 'state', 'nonce', 'verifier', 'returnUrl'] as const)
      if (typeof flow[field] !== 'string') return undefined
    if (flow.flow !== undefined && typeof flow.flow !== 'string') return undefined
    return flow
  } catch {
    return undefined
  }
}
