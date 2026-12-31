/**
 * Story 643 in a site folder: `crombolo mcp` on stdio, through a real MCP
 * client, reads and changes the site as the person signed in, and the audit log
 * says the change came through the agent; a command run with an agent's own
 * token, as the site's endpoint runs one, acts as the person who allowed it;
 * and with --profile it offers what reaches a hosted site, acting there.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AuthService, AuthStore } from '@crombolo/auth'
import { DocumentRepository, WorkspaceRepository } from '@crombolo/data'
import { bootstrapDatabase } from '@crombolo/server'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { ROOT } from '../scripts/packages.ts'
import { ADMIN, BACKOFFICE, type Harness, signedInServer } from './support/harness.ts'
import {
  keepSignIn,
  type LocalSite,
  localSite,
  sessionFor,
  withSiteDb,
} from './support/local-site.ts'
import { cliLive } from './support/published.ts'

const BIN = join(ROOT, 'packages/cli/bin/crombolo.ts')

const cleanup: Array<() => Promise<void> | void> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

async function site(): Promise<LocalSite> {
  const here = localSite('mcp-cli')
  cleanup.push(() => rmSync(here.dir, { recursive: true, force: true }))
  await (await bootstrapDatabase(here.config)).db.close()
  return here
}

const audited = (here: LocalSite) =>
  withSiteDb(here, (db) =>
    db.query<{ action: string; user_name: string; detail: string | null }>(
      "SELECT action, user_name, detail FROM audit_entry WHERE entity_type = 'DictionaryItem' OR action LIKE '%Dictionary%'",
    ),
  )

/** An agent allowed by the administrator, as the endpoint's sign-in leaves it: its access token. */
function agentToken(here: LocalSite, toolSet: 'read' | 'content' | 'all' = 'content') {
  return withSiteDb(here, async (db) => {
    const store = new AuthStore(db)
    const auth = new AuthService(store)
    const user = await store.findUserByLogin(ADMIN.username)
    if (!user) throw new Error('no administrator')
    const back = 'http://localhost:4000/cb'
    const registered = await auth.registerAgent('Claude', [back])
    if (!registered.ok) throw new Error(registered.description)
    const verifier = 'v'.repeat(50)
    const started = await auth.startAgentAuthorization({
      clientId: registered.clientId,
      redirectUri: back,
      state: null,
      codeChallenge: createHash('sha256').update(verifier).digest('base64url'),
      codeChallengeMethod: 'S256',
      responseType: 'code',
    })
    if (!started.ok) throw new Error(started.description)
    const redirect = await auth.decideAgent(started.requestId, user.id, { allow: true, toolSet })
    const code = new URL(redirect ?? '').searchParams.get('code') ?? ''
    const granted = await auth.exchangeAgentCode({
      code,
      clientId: registered.clientId,
      redirectUri: back,
      codeVerifier: verifier,
    })
    if (!granted.ok) throw new Error(granted.description)
    return granted.grant.accessToken
  })
}

describe('crombolo mcp in a site folder', () => {
  test('reads and changes the site as the person signed in, through the agent', async () => {
    const here = await site()
    await keepSignIn(here, await sessionFor(here, ADMIN.username))
    const client = new Client({ name: 'a test agent', version: '1.0.0' })
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [BIN, 'mcp'],
        cwd: here.dir,
        env: here.env({ CROMBOLO_CLI_ACCESS: 'sign-in' }),
        stderr: 'ignore',
      }),
    )
    try {
      const set = await client.callTool({
        name: 'dictionary_set',
        arguments: { key: 'Opening', value: 'Open daily', culture: 'en-US' },
      })
      expect(set.isError, JSON.stringify(set.content)).toBeFalsy()
      const listed = await client.callTool({ name: 'dictionary_list', arguments: {} })
      expect(JSON.stringify(listed.structuredContent)).toContain('Opening')
      const refused = await client.callTool({
        name: 'dictionary_set',
        arguments: { key: 'Opening', value: 'x' },
      })
      expect(refused.isError).toBe(true)
    } finally {
      await client.close()
    }
    const [entry] = await audited(here)
    expect(entry?.user_name).toBe('Administrator')
    expect(entry?.detail).toContain('through a test agent, over MCP')
  }, 60_000)
})

describe('an agent in a workspace (story 906)', () => {
  test('copies a Library item there, and Main has no copy', async () => {
    const here = await site()
    await keepSignIn(here, await sessionFor(here, ADMIN.username))
    const client = new Client({ name: 'a test agent', version: '1.0.0' })
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [BIN, 'mcp'],
        cwd: here.dir,
        env: here.env({ CROMBOLO_CLI_ACCESS: 'sign-in', CROMBOLO_WORKSPACES: 'true' }),
        stderr: 'ignore',
      }),
    )
    const call = async (name: string, args: Record<string, unknown>) => {
      const answer = await client.callTool({ name, arguments: args })
      expect(answer.isError, JSON.stringify(answer.content)).toBeFalsy()
      return answer.structuredContent as { key: string }
    }
    try {
      await call('content_new', {
        path: 'library:/Main menu',
        type: 'menu',
        workspace: 'Spring sale',
        new: true,
      })
      const copied = await call('content_copy', {
        page: 'library:/Main menu',
        to: 'library:/',
        workspace: 'Spring sale',
      })
      const held = await withSiteDb(here, async (db) => {
        const workspace = (await new WorkspaceRepository(db).all())[0]?.id
        const at = async (scope: { workspace?: number }) =>
          (await new DocumentRepository(db, { kind: 'element', ...scope }).byKey(copied.key)) !==
          undefined
        return { workspace: await at({ workspace }), main: await at({}) }
      })
      expect(held).toEqual({ workspace: true, main: false })
    } finally {
      await client.close()
    }
  }, 60_000)
})

describe('a command run with an agent’s token', () => {
  test('acts as the person who allowed the agent, and says so in the audit log', async () => {
    const here = await site()
    const token = await agentToken(here)
    const nobody = {
      CROMBOLO_CLI_ACCESS: 'sign-in',
      CROMBOLO_CREDENTIALS_FILE: join(here.dir, 'none'),
    }
    const run = cliLive(
      here,
      ['dictionary', 'set', 'Opening', 'Open daily', '--culture', 'en-US'],
      {
        ...nobody,
        CROMBOLO_TOKEN: token,
      },
    )
    expect(run.code, run.err).toBe(0)
    const [entry] = await audited(here)
    expect(entry?.user_name).toBe('Administrator')
    expect(entry?.detail).toContain('through Claude, over MCP')
    const stranger = cliLive(here, ['dictionary', 'list'], {
      ...nobody,
      CROMBOLO_TOKEN: 'not-a-token',
    })
    expect(stranger.code).toBe(4)
  }, 60_000)
})

describe('crombolo mcp --profile, on a hosted site', () => {
  test('offers what reaches a hosted site, and acts there as the person', async () => {
    const h: Harness = await signedInServer({
      config: {
        cliTokens: true,
        remote: {
          enabled: true,
          environment: 'production',
          protected: false,
          approvals: false,
          maxUploadBytes: 1024 ** 2,
        },
      },
    })
    const listening = Bun.serve({ port: 0, fetch: (request) => h.server.fetch(request) })
    cleanup.push(async () => {
      await listening.stop(true)
      await h.db.close()
    })
    const dir = mkdtempSync(join(process.cwd(), 'output', 'mcp-hosted-'))
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
    writeFileSync(join(dir, 'profiles'), `[prod]\nurl = "http://localhost:${listening.port}"\n`)
    const made = (await (
      await h.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'agent' })
    ).json()) as { token: string }
    const client = new Client({ name: 'a test agent', version: '1.0.0' })
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [BIN, 'mcp', '--profile', 'prod'],
        cwd: dir,
        env: {
          ...(process.env as Record<string, string>),
          CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
          CROMBOLO_TOKEN: made.token,
        },
        stderr: 'ignore',
      }),
    )
    try {
      const names = (await client.listTools()).tools.map((tool) => tool.name)
      expect(names).toContain('audit_list')
      expect(names).toContain('content_publish')
      expect(names).toContain('content_new')
      // It writes this folder's content files, never a hosted site's.
      expect(names).not.toContain('content_export')
      const audit = await client.callTool({ name: 'audit_list', arguments: { limit: 5 } })
      expect(audit.isError, JSON.stringify(audit.content)).toBeFalsy()
      expect(audit.structuredContent).toHaveProperty('items')
      const missing = await client.callTool({
        name: 'content_show',
        arguments: { page: '/Nowhere' },
      })
      expect(missing.isError).toBe(true)
      expect(JSON.stringify(missing.content)).toContain('not_found')
    } finally {
      await client.close()
    }
  }, 120_000)
})
