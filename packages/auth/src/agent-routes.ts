/**
 * The OAuth endpoints a person's agent signs in through (story 643): the
 * metadata it finds them by (RFC 8414, RFC 9728), registering itself (RFC
 * 7591), the authorization request a person answers in the back office, and
 * the token endpoint. Bearer tokens and no cookies, so any origin may call them.
 */
import type { AuthService, ResolvedAgent } from './service.ts'
import type { UserRow } from './store.ts'

export interface AgentRouteOptions {
  service: AuthService
  backOfficePath: string
  /** Where the MCP endpoint is, `/crombolo/mcp`; the OAuth endpoints sit below it. */
  mcpPath: string
  onSignIn?: (user: UserRow, agent: ResolvedAgent, request: Request) => Promise<void>
}

export const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
  'access-control-allow-headers':
    'authorization, content-type, mcp-protocol-version, mcp-session-id',
  'access-control-expose-headers': 'www-authenticate, mcp-session-id',
}

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { ...CORS_HEADERS, 'cache-control': 'no-store' } })

const oauthError = (error: string, description: string, status = 400) =>
  json({ error, error_description: description }, status)

/** Where a protected resource's metadata is, for the 401 that points an agent at it. */
export const protectedResourceMetadataPath = (mcpPath: string) =>
  `/.well-known/oauth-protected-resource${mcpPath}`

export function createAgentRoutes(options: AgentRouteOptions) {
  const { service, mcpPath } = options
  const authorizationServer = (origin: string) => ({
    issuer: origin,
    authorization_endpoint: `${origin}${mcpPath}/authorize`,
    token_endpoint: `${origin}${mcpPath}/token`,
    registration_endpoint: `${origin}${mcpPath}/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['mcp:read', 'mcp:content', 'mcp:all'],
  })
  const protectedResource = (origin: string) => ({
    resource: `${origin}${mcpPath}`,
    authorization_servers: [origin],
    bearer_methods_supported: ['header'],
    scopes_supported: ['mcp:read', 'mcp:content', 'mcp:all'],
  })

  async function register(request: Request): Promise<Response> {
    const body = (await request.json().catch(() => undefined)) as
      | { client_name?: unknown; redirect_uris?: unknown; token_endpoint_auth_method?: unknown }
      | undefined
    if (!body) return oauthError('invalid_client_metadata', 'Send the metadata as JSON.')
    if (body.token_endpoint_auth_method !== undefined && body.token_endpoint_auth_method !== 'none')
      return oauthError('invalid_client_metadata', 'Only token_endpoint_auth_method none.')
    const uris = Array.isArray(body.redirect_uris)
      ? body.redirect_uris.filter((uri): uri is string => typeof uri === 'string')
      : []
    const name = typeof body.client_name === 'string' ? body.client_name : 'An agent'
    const made = await service.registerAgent(name, uris)
    if (!made.ok) return oauthError(made.error, made.description)
    return json(
      {
        client_id: made.clientId,
        client_name: name.trim().slice(0, 100),
        redirect_uris: uris,
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
      },
      201,
    )
  }

  async function authorize(url: URL): Promise<Response> {
    const q = (name: string) => url.searchParams.get(name) ?? ''
    const started = await service.startAgentAuthorization({
      clientId: q('client_id'),
      redirectUri: q('redirect_uri'),
      state: url.searchParams.get('state'),
      codeChallenge: q('code_challenge'),
      codeChallengeMethod: q('code_challenge_method'),
      responseType: q('response_type'),
    })
    if (!started.ok) {
      if (!started.redirect) return oauthError(started.error, started.description)
      const back = new URL(q('redirect_uri'))
      back.searchParams.set('error', started.error)
      back.searchParams.set('error_description', started.description)
      if (url.searchParams.has('state')) back.searchParams.set('state', q('state'))
      return new Response(null, { status: 302, headers: { location: back.toString() } })
    }
    const page = `${options.backOfficePath}/agent?request=${encodeURIComponent(started.requestId)}`
    return new Response(null, { status: 302, headers: { location: page } })
  }

  async function token(request: Request): Promise<Response> {
    const form = new URLSearchParams(await request.text())
    const grantType = form.get('grant_type') ?? ''
    const clientId = form.get('client_id') ?? ''
    if (grantType === 'authorization_code') {
      const result = await service.exchangeAgentCode({
        code: form.get('code') ?? '',
        clientId,
        redirectUri: form.get('redirect_uri') ?? '',
        codeVerifier: form.get('code_verifier') ?? '',
      })
      if (!result.ok) return oauthError(result.error, result.description)
      if (result.user && result.agent) await options.onSignIn?.(result.user, result.agent, request)
      return json({
        access_token: result.grant.accessToken,
        refresh_token: result.grant.refreshToken,
        token_type: 'Bearer',
        expires_in: result.grant.expiresIn,
        scope: result.agent ? `mcp:${result.agent.toolSet}` : undefined,
      })
    }
    if (grantType === 'refresh_token') {
      const result = await service.refresh(
        form.get('refresh_token') ?? '',
        `crombolo-agent:${clientId}`,
      )
      if (!result.ok) return oauthError(result.error, result.description)
      return json({
        access_token: result.grant.accessToken,
        refresh_token: result.grant.refreshToken,
        token_type: 'Bearer',
        expires_in: result.grant.expiresIn,
      })
    }
    return oauthError('unsupported_grant_type', `Unsupported grant_type '${grantType}'.`)
  }

  return {
    /** Answers one of the OAuth paths, or undefined for any other. */
    async handle(request: Request, url: URL): Promise<Response | undefined> {
      const { pathname, origin } = url
      const ours =
        pathname.startsWith('/.well-known/oauth-') ||
        pathname === `${mcpPath}/register` ||
        pathname === `${mcpPath}/authorize` ||
        pathname === `${mcpPath}/token`
      if (!ours) return undefined
      if (request.method === 'OPTIONS')
        return new Response(null, { status: 204, headers: CORS_HEADERS })
      if (request.method === 'GET') {
        if (
          pathname === '/.well-known/oauth-authorization-server' ||
          pathname === `/.well-known/oauth-authorization-server${mcpPath}`
        )
          return json(authorizationServer(origin))
        if (
          pathname === '/.well-known/oauth-protected-resource' ||
          pathname === protectedResourceMetadataPath(mcpPath)
        )
          return json(protectedResource(origin))
        if (pathname === `${mcpPath}/authorize`) return authorize(url)
      }
      if (request.method === 'POST') {
        if (pathname === `${mcpPath}/register`) return register(request)
        if (pathname === `${mcpPath}/token`) return token(request)
      }
      return undefined
    },
  }
}
