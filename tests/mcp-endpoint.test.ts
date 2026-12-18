/**
 * Story 643: the site's MCP endpoint — an agent registers itself, a signed-in
 * person allows it, choosing what it may do, and it calls the site's commands
 * as tools with its own token: through the OAuth code with PKCE, its metadata,
 * refreshing, signing out from the profile, and each refusal on the way.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { AuditLog } from '@crombolo/data'
import type { RunOptions, RunResult, ToolSet } from '@crombolo/mcp'
import { toolsFor } from '@crombolo/mcp'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { loadCli } from '../packages/cli/src/load.ts'
import { commandInfos } from '../packages/cli/src/support/mcp-tools.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'

const SECURITY = `${V1}/security/back-office`
const MCP = `${ORIGIN}/crombolo/mcp`
const BACK = 'http://localhost:33418/callback'
const commands = commandInfos((await loadCli()).config.commands)

const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
})

/** What the endpoint asked the command line to run, answered as a site would. */
function runner() {
  const calls: RunOptions[] = []
  const run = async (options: RunOptions): Promise<RunResult> => {
    if (options.argv[0] === 'mcp' && options.argv[1] === 'tools') {
      const set = options.argv[options.argv.indexOf('--tools') + 1] as ToolSet
      const tools = toolsFor(commands, set, { remote: options.argv.includes('--remote') })
      return { ok: true, json: { tools }, text: '' }
    }
    calls.push(options)
    const json = { pages: [{ key: 'k', name: 'Opening hours', changed: true }], scheduled: false }
    return { ok: true, json, text: JSON.stringify(json) }
  }
  return { calls, run }
}

async function site(access: 'read' | 'content' | 'all' = 'all', enabled = true) {
  const { calls, run } = runner()
  const h = await signedInServer({
    config: {
      remote: {
        enabled,
        access: enabled ? access : 'off',
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
      },
    },
    server: { mcpRunner: run },
  })
  open.push(h)
  return { h, calls }
}

/** A request from the agent: no cookies. */
const agent = (h: Harness, path: string, init: RequestInit = {}) =>
  h.server.fetch(new Request(`${ORIGIN}${path}`, init))

const form = (fields: Record<string, string>): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(fields).toString(),
})

const verifier = 'a-verifier-long-enough-to-be-one-of-pkce-s-own-43-chars-at-least'
const challenge = createHash('sha256').update(verifier).digest('base64url')

async function register(h: Harness, uris = [BACK]) {
  return agent(h, '/crombolo/mcp/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: 'Claude', redirect_uris: uris }),
  })
}

/** Registers, asks, and has the signed-in person answer: the address the agent is sent back to. */
async function allowed(h: Harness, toolSet: string | false = 'content') {
  const { client_id } = (await (await register(h)).json()) as { client_id: string }
  const asked = await agent(
    h,
    `/crombolo/mcp/authorize?${new URLSearchParams({
      response_type: 'code',
      client_id,
      redirect_uri: BACK,
      state: 'xyz',
      code_challenge: challenge,
      code_challenge_method: 'S256',
    })}`,
  )
  expect(asked.status).toBe(302)
  const page = new URL(asked.headers.get('location') ?? '', ORIGIN)
  expect(page.pathname).toBe(`${BACKOFFICE}/agent`)
  const request = page.searchParams.get('request') ?? ''
  // The page asking the person, which may reach the agent to tell it of a decline, and no other.
  const shown = await h.call(`${page.pathname}${page.search}`)
  expect(shown.status).toBe(200)
  expect(await shown.text()).toContain('<crombolo-agent')
  expect(shown.headers.get('content-security-policy')).toContain(
    "connect-src 'self' http://localhost:33418;",
  )
  const decided = await h.post(`${SECURITY}/agent/decide`, {
    request,
    allow: toolSet !== false,
    toolSet: toolSet || undefined,
  })
  expect(decided.status).toBe(200)
  const { redirect } = (await decided.json()) as { redirect: string }
  return { clientId: client_id, request, back: new URL(redirect) }
}

async function tokens(h: Harness, toolSet = 'content') {
  const { clientId, back } = await allowed(h, toolSet)
  const answer = await agent(
    h,
    '/crombolo/mcp/token',
    form({
      grant_type: 'authorization_code',
      code: back.searchParams.get('code') ?? '',
      client_id: clientId,
      redirect_uri: BACK,
      code_verifier: verifier,
    }),
  )
  expect(answer.status).toBe(200)
  const granted = (await answer.json()) as {
    access_token: string
    refresh_token: string
    scope: string
  }
  return { clientId, ...granted }
}

async function mcpClient(h: Harness, token: string) {
  const client = new Client({ name: 'Claude', version: '1.0.0' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(MCP), {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
      fetch: (url, init) => h.server.fetch(new Request(url, init)),
    }),
  )
  return client
}

describe(`an agent signing in to the MCP endpoint (${dialectUnderTest})`, () => {
  test('finds the endpoint’s sign-in from its metadata, after a 401 that points there', async () => {
    const { h } = await site()
    const refused = await agent(h, '/crombolo/mcp', { method: 'POST' })
    expect(refused.status).toBe(401)
    expect(refused.headers.get('www-authenticate')).toBe(
      `Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/crombolo/mcp"`,
    )
    const resource = (await (
      await agent(h, '/.well-known/oauth-protected-resource/crombolo/mcp')
    ).json()) as { resource: string; authorization_servers: string[] }
    expect(resource).toMatchObject({ resource: MCP, authorization_servers: [ORIGIN] })
    const server = (await (await agent(h, '/.well-known/oauth-authorization-server')).json()) as {
      code_challenge_methods_supported: string[]
      registration_endpoint: string
      token_endpoint: string
    }
    expect(server).toMatchObject({
      code_challenge_methods_supported: ['S256'],
      registration_endpoint: `${MCP}/register`,
      token_endpoint: `${MCP}/token`,
    })
  })

  test('registers only an agent that returns over https, or to this machine', async () => {
    const { h } = await site()
    expect((await register(h, ['http://evil.example/cb'])).status).toBe(400)
    expect((await register(h, ['https://claude.ai/api/mcp/auth_callback'])).status).toBe(201)
    expect((await register(h, [BACK])).status).toBe(201)
  })

  test('is allowed by the person, with what it may do, and holds a token for that alone', async () => {
    const { h, calls } = await site()
    const { clientId, request, back } = await allowed(h, 'content')
    expect(back.origin + back.pathname).toBe(BACK)
    expect(back.searchParams.get('state')).toBe('xyz')
    // Answered once: the page says it is no longer waiting.
    expect((await h.call(`${SECURITY}/agent/pending?request=${request}`)).status).toBe(404)

    const wrong = await agent(
      h,
      '/crombolo/mcp/token',
      form({
        grant_type: 'authorization_code',
        code: back.searchParams.get('code') ?? '',
        client_id: clientId,
        redirect_uri: BACK,
        code_verifier: `${verifier}-not`,
      }),
    )
    expect(((await wrong.json()) as { error: string }).error).toBe('invalid_grant')
    const exchange = () =>
      agent(
        h,
        '/crombolo/mcp/token',
        form({
          grant_type: 'authorization_code',
          code: back.searchParams.get('code') ?? '',
          client_id: clientId,
          redirect_uri: BACK,
          code_verifier: verifier,
        }),
      )
    const granted = (await (await exchange()).json()) as { access_token: string; scope: string }
    expect(granted.scope).toBe('mcp:content')
    expect((await exchange()).status).toBe(400)

    // Its token reaches the endpoint and nothing else.
    const elsewhere = await agent(h, `${V1}/user/current`, {
      headers: { authorization: `Bearer ${granted.access_token}` },
    })
    expect(elsewhere.status).toBe(401)

    const client = await mcpClient(h, granted.access_token)
    try {
      const { tools } = await client.listTools()
      const names = tools.map((tool) => tool.name)
      expect(names).toContain('content_publish')
      expect(names).not.toContain('types_new')
      expect(names).not.toContain('media_import')
      const published = await client.callTool({
        name: 'content_publish',
        arguments: { page: '/Home/Opening hours' },
      })
      expect(published.isError).toBeFalsy()
      expect(published.structuredContent).toMatchObject({ scheduled: false })
    } finally {
      await client.close()
    }
    const [call] = calls
    expect(call?.argv).toEqual(['content', 'publish', '-o', 'json', '--', '/Home/Opening hours'])
    expect(call?.env?.CROMBOLO_TOKEN).toBe(granted.access_token)
    expect(call?.env?.CROMBOLO_PROFILE).toBeUndefined()
    expect(call?.cwd).toBe(h.server.config.siteDir)

    const audit = await new AuditLog(h.server.db).query()
    expect(audit.items.map((entry) => entry.detail)).toContain('Agent Claude, allowed content')
  })

  test('is listed beside terminals in the profile, and signed out there', async () => {
    const { h } = await site()
    const granted = await tokens(h, 'read')
    const listed = await h.json<Array<{ id: number; kind: string; name: string; toolSet: string }>>(
      `${SECURITY}/devices`,
    )
    const mine = listed.find((device) => device.kind === 'agent')
    expect(mine).toMatchObject({ name: 'Claude', toolSet: 'read' })

    const renewed = await agent(
      h,
      '/crombolo/mcp/token',
      form({
        grant_type: 'refresh_token',
        refresh_token: granted.refresh_token,
        client_id: granted.clientId,
      }),
    )
    expect(renewed.status).toBe(200)
    const fresh = ((await renewed.json()) as { access_token: string }).access_token

    expect((await h.del(`${SECURITY}/devices/${mine?.id}`)).status).toBe(204)
    const gone = await agent(h, '/crombolo/mcp', {
      method: 'POST',
      headers: { authorization: `Bearer ${fresh}`, 'content-type': 'application/json' },
      body: '{}',
    })
    expect(gone.status).toBe(401)
  })

  test('declined, it is sent back saying so, and holds nothing', async () => {
    const { h } = await site()
    const { back } = await allowed(h, false)
    expect(back.searchParams.get('error')).toBe('access_denied')
    expect(back.searchParams.get('code')).toBeNull()
  })

  test('is refused a request with no PKCE, or an address it did not register', async () => {
    const { h } = await site()
    const { client_id } = (await (await register(h)).json()) as { client_id: string }
    const ask = (params: Record<string, string>) =>
      agent(
        h,
        `/crombolo/mcp/authorize?${new URLSearchParams({ response_type: 'code', client_id, redirect_uri: BACK, ...params })}`,
      )
    const plain = await ask({ code_challenge: 'x'.repeat(43), code_challenge_method: 'plain' })
    expect(plain.status).toBe(302)
    expect(new URL(plain.headers.get('location') ?? '').searchParams.get('error')).toBe(
      'invalid_request',
    )
    const stranger = await ask({
      redirect_uri: 'https://elsewhere.example/cb',
      code_challenge: challenge,
      code_challenge_method: 'S256',
    })
    expect(stranger.status).toBe(400)
  })

  test('offers no more than the remote’s access allows', async () => {
    const { h } = await site('read')
    const { client_id } = (await (await register(h)).json()) as { client_id: string }
    const asked = await agent(
      h,
      `/crombolo/mcp/authorize?${new URLSearchParams({
        response_type: 'code',
        client_id,
        redirect_uri: BACK,
        code_challenge: challenge,
        code_challenge_method: 'S256',
      })}`,
    )
    const request = new URL(asked.headers.get('location') ?? '', ORIGIN).searchParams.get('request')
    const pending = await h.json<{ toolSets: string[]; name: string; returnsTo: string }>(
      `${SECURITY}/agent/pending?request=${request}`,
    )
    expect(pending).toMatchObject({
      toolSets: ['read'],
      name: 'Claude',
      returnsTo: 'localhost:33418',
    })
    expect(
      (await h.post(`${SECURITY}/agent/decide`, { request, allow: true, toolSet: 'content' }))
        .status,
    ).toBe(400)
  })

  test('is not there where the remote is off', async () => {
    const { h } = await site('all', false)
    expect((await agent(h, '/.well-known/oauth-authorization-server')).status).not.toBe(200)
    expect((await agent(h, '/crombolo/mcp', { method: 'POST' })).status).toBe(404)
    expect((await h.call(`${BACKOFFICE}/agent?request=x`)).status).not.toBe(200)
  })
})
