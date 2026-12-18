/**
 * A person's own agent signing in to the site's MCP endpoint (story 643):
 * OAuth 2.1's authorization code with PKCE (S256 only), for a client that
 * registered itself (RFC 7591). The person allows it by name, choosing what it
 * may do; it then holds tokens acting as them, listed and signed out with their
 * signed-in devices. docs/mcp.md.
 */
import { type Db, DbDate } from '@crombolo/data'
import { generateToken, hashToken } from './pkce.ts'

/** The client an agent's tokens are issued to, with its registered id after the colon. */
export const AGENT_CLIENT_PREFIX = 'crombolo-agent:'
export const agentClientOf = (clientId: string): string | undefined =>
  clientId.startsWith(AGENT_CLIENT_PREFIX) ? clientId.slice(AGENT_CLIENT_PREFIX.length) : undefined

/** What an agent may do: the tools it is given. */
export type AgentToolSet = 'read' | 'content' | 'all'
export const AGENT_TOOL_SETS: readonly AgentToolSet[] = ['read', 'content', 'all']
/** An agent token's scope names its set. */
export const agentScope = (set: AgentToolSet): string => `mcp:${set}`
export const setOfScope = (scope: string): AgentToolSet | undefined => {
  const set = scope.startsWith('mcp:') ? scope.slice(4) : ''
  return (AGENT_TOOL_SETS as readonly string[]).includes(set) ? (set as AgentToolSet) : undefined
}

/** How long a person has to allow an agent, and an agent to use its code. */
export const AGENT_REQUEST_SECONDS = 10 * 60
export const AGENT_CODE_SECONDS = 60

export interface AgentClient {
  clientId: string
  name: string
  redirectUris: string[]
}

export type AgentStatus = 'pending' | 'approved' | 'denied' | 'issued'

export interface AgentAuthorization {
  id: number
  requestId: string
  clientId: string
  redirectUri: string
  state: string | null
  codeChallenge: string
  toolSet: AgentToolSet | null
  status: AgentStatus
  userId: number | null
  expiresAt: Date
}

/**
 * Whether an agent may be sent back to this address: https, or http on this
 * machine only, as RFC 8252 allows a native app; never with a fragment.
 */
export function redirectAllowed(uri: string): boolean {
  let url: URL
  try {
    url = new URL(uri)
  } catch {
    return false
  }
  if (url.hash || url.username || url.password) return false
  if (url.protocol === 'https:') return true
  return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
}

const mapAuthorization = (row: Record<string, unknown>): AgentAuthorization => ({
  id: Number(row.id),
  requestId: String(row.request_id),
  clientId: String(row.client_id),
  redirectUri: String(row.redirect_uri),
  state: row.state === null || row.state === undefined ? null : String(row.state),
  codeChallenge: String(row.code_challenge),
  toolSet: (row.tool_set ?? null) as AgentToolSet | null,
  status: String(row.status) as AgentStatus,
  userId: row.user_id === null || row.user_id === undefined ? null : Number(row.user_id),
  expiresAt: DbDate.fromDb(row.expires_at) ?? new Date(0),
})

export class AgentStore {
  #db: Db

  constructor(db: Db) {
    this.#db = db
  }

  async register(name: string, redirectUris: readonly string[]): Promise<AgentClient> {
    const clientId = generateToken(18)
    await this.#db.q
      .insertInto('agent_client')
      .values({
        client_id: clientId,
        client_name: name,
        redirect_uris: JSON.stringify(redirectUris),
        create_date: DbDate.toDb(new Date()),
      })
      .execute()
    return { clientId, name, redirectUris: [...redirectUris] }
  }

  async client(clientId: string): Promise<AgentClient | undefined> {
    const row = await this.#db.q
      .selectFrom('agent_client')
      .selectAll()
      .where('client_id', '=', clientId)
      .executeTakeFirst()
    return row
      ? {
          clientId: String(row.client_id),
          name: String(row.client_name),
          redirectUris: JSON.parse(String(row.redirect_uris)) as string[],
        }
      : undefined
  }

  async request(init: {
    clientId: string
    redirectUri: string
    state: string | null
    codeChallenge: string
  }): Promise<string> {
    const requestId = generateToken(24)
    await this.#db.q
      .insertInto('agent_authorization')
      .values({
        request_id: requestId,
        client_id: init.clientId,
        redirect_uri: init.redirectUri,
        state: init.state,
        code_challenge: init.codeChallenge,
        status: 'pending',
        expires_at: DbDate.toDb(new Date(Date.now() + AGENT_REQUEST_SECONDS * 1000)),
        create_date: DbDate.toDb(new Date()),
      })
      .execute()
    return requestId
  }

  async byRequest(requestId: string): Promise<AgentAuthorization | undefined> {
    const row = await this.#db.q
      .selectFrom('agent_authorization')
      .selectAll()
      .where('request_id', '=', requestId)
      .executeTakeFirst()
    return row ? mapAuthorization(row) : undefined
  }

  async byCode(code: string): Promise<AgentAuthorization | undefined> {
    const row = await this.#db.q
      .selectFrom('agent_authorization')
      .selectAll()
      .where('code_hash', '=', hashToken(code))
      .executeTakeFirst()
    return row ? mapAuthorization(row) : undefined
  }

  /** Allows or declines a waiting one; the code to send back when allowed, false when not waiting. */
  async decide(
    id: number,
    userId: number,
    decision: { allow: true; toolSet: AgentToolSet } | { allow: false },
  ): Promise<string | false | undefined> {
    const code = decision.allow ? generateToken() : undefined
    const rows = await this.#db.q
      .updateTable('agent_authorization')
      .set({
        status: decision.allow ? 'approved' : 'denied',
        user_id: userId,
        tool_set: decision.allow ? decision.toolSet : null,
        code_hash: code ? hashToken(code) : null,
        expires_at: DbDate.toDb(new Date(Date.now() + AGENT_CODE_SECONDS * 1000)),
      })
      .where('id', '=', id)
      .where('status', '=', 'pending')
      .returning('id')
      .execute()
    if (rows.length === 0) return false
    return code
  }

  /** Marks an allowed one as having had its tokens, once; false if it already had. */
  async issued(id: number): Promise<boolean> {
    const rows = await this.#db.q
      .updateTable('agent_authorization')
      .set({ status: 'issued' })
      .where('id', '=', id)
      .where('status', '=', 'approved')
      .returning('id')
      .execute()
    return rows.length > 0
  }
}
