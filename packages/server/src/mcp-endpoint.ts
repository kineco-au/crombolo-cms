/**
 * The site's MCP endpoint (story 643): a person's agent, signed in as them
 * through OAuth, calls the site's commands as tools over streamable HTTP. Each
 * call is a `crombolo` process of its own in the site's folder, acting as the
 * person through the agent's token. The server never loads the CLI: the tools
 * themselves come from it too, as data. What answers an agent is loaded at the first
 * one's request (story 821). docs/mcp.md.
 */
import {
  type AgentToolSet,
  type AuthService,
  CORS_HEADERS,
  createAgentRoutes,
  protectedResourceMetadataPath,
  type ResolvedAgent,
  type UserRow,
} from '@crombolo/auth'
import type { RunOptions, RunResult, Tool } from '@crombolo/mcp'
import { LaterPartError, laterPart, partUnavailable } from './later-part.ts'

export const MCP_PATH = '/crombolo/mcp'

/** Calls one person may have running at once. */
export const MCP_CALLS_PER_PERSON = 2

type Mcp = typeof import('@crombolo/mcp')
const mcpPart = laterPart("The assistant's tools", () => import('@crombolo/mcp'))

/** Runs a `crombolo` command line; a test gives its own. */
export type McpRunner = (options: RunOptions) => Promise<RunResult>

export interface McpEndpointOptions {
  auth: AuthService
  backOfficePath: string
  siteDir: string
  version: string
  /** The sets an agent may hold, as the remote's access allows. */
  toolSets: () => readonly AgentToolSet[]
  run?: McpRunner
  /** Loads what answers an agent; a test gives its own. */
  load?: () => Promise<Mcp>
  /** The command line that starts `crombolo`, `bun` and its bin; found beside the site when absent. */
  cli?: readonly string[]
  onSignIn?: (user: UserRow, agent: ResolvedAgent, request: Request) => Promise<void>
}

/** `crombolo`'s bin, as the site installs it. */
function cliCommand(siteDir: string): string[] {
  for (const from of [siteDir, import.meta.dir]) {
    try {
      return [process.execPath, Bun.resolveSync('@crombolo/cli/bin', from)]
    } catch {}
  }
  throw new Error('The crombolo command line is not installed beside this site.')
}

/** The narrower of the set an agent was allowed and what the site allows now. */
function setNow(allowed: AgentToolSet, sets: readonly AgentToolSet[]): AgentToolSet | undefined {
  const order: AgentToolSet[] = ['read', 'content', 'all']
  const most = sets.reduce<AgentToolSet | undefined>(
    (best, set) => (best === undefined || order.indexOf(set) > order.indexOf(best) ? set : best),
    undefined,
  )
  if (!most) return undefined
  return order.indexOf(allowed) <= order.indexOf(most) ? allowed : most
}

export function createMcpEndpoint(options: McpEndpointOptions) {
  const load = options.load ?? mcpPart
  const routes = createAgentRoutes({
    service: options.auth,
    backOfficePath: options.backOfficePath,
    mcpPath: MCP_PATH,
    onSignIn: options.onSignIn,
  })
  let cli: readonly string[] | undefined = options.cli
  const command = () => {
    cli ??= cliCommand(options.siteDir)
    return cli
  }
  const tools = new Map<AgentToolSet, Promise<Tool[]>>()
  const running = new Map<number, number>()

  /** The tools a set offers here, asked of the command line once. */
  function toolsOf(set: AgentToolSet, run: McpRunner): Promise<Tool[]> {
    let found = tools.get(set)
    if (!found) {
      found = run({
        command: command(),
        argv: ['mcp', 'tools', '--tools', set, '--remote', '-o', 'json'],
        cwd: options.siteDir,
        env: { ...process.env },
      }).then((result) => {
        if (!result.ok) throw new Error(`crombolo mcp tools: ${result.message}`)
        return (result.json as { tools: Tool[] }).tools
      })
      found.catch(() => tools.delete(set))
      tools.set(set, found)
    }
    return found
  }

  const unauthorized = (origin: string, error?: string) =>
    new Response(null, {
      status: 401,
      headers: {
        ...CORS_HEADERS,
        'www-authenticate': `Bearer resource_metadata="${origin}${protectedResourceMetadataPath(MCP_PATH)}"${error ? `, error="${error}"` : ''}`,
      },
    })

  async function serve(request: Request, url: URL): Promise<Response> {
    if (request.method === 'OPTIONS')
      return new Response(null, { status: 204, headers: CORS_HEADERS })
    const bearer = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]
    if (!bearer) return unauthorized(url.origin)
    const identity = await options.auth.resolveAgentToken(bearer)
    if (!identity) return unauthorized(url.origin, 'invalid_token')
    if (request.method !== 'POST')
      return new Response(null, { status: 405, headers: { ...CORS_HEADERS, allow: 'POST' } })
    const set = setNow(identity.agent.toolSet, options.toolSets())
    if (!set) return new Response(null, { status: 404, headers: CORS_HEADERS })
    const userId = identity.user.id
    const mcp = await load()
    const run = options.run ?? mcp.runCommand
    const response = await mcp.answerHttp(request, {
      name: 'crombolo',
      version: options.version,
      tools: await toolsOf(set, run),
      call: async (_tool, argv) => {
        if ((running.get(userId) ?? 0) >= MCP_CALLS_PER_PERSON)
          return {
            ok: false,
            kind: 'conflict',
            message: 'Wait for your other calls to finish, then try again.',
          }
        running.set(userId, (running.get(userId) ?? 0) + 1)
        try {
          const env: Record<string, string | undefined> = { ...process.env, CROMBOLO_TOKEN: bearer }
          // It acts on this site, in its folder, whatever profile or workspace the server was started with.
          delete env.CROMBOLO_PROFILE
          delete env.CROMBOLO_PROFILE_URL
          delete env.CROMBOLO_WORKSPACE
          return await run({ command: command(), argv, cwd: options.siteDir, env })
        } finally {
          const left = (running.get(userId) ?? 1) - 1
          if (left > 0) running.set(userId, left)
          else running.delete(userId)
        }
      },
    })
    const headers = new Headers(response.headers)
    for (const [name, value] of Object.entries(CORS_HEADERS)) headers.set(name, value)
    return new Response(response.body, { status: response.status, headers })
  }

  return {
    /** Answers the endpoint, its OAuth paths and metadata; undefined for any other path. */
    async handle(request: Request, url: URL): Promise<Response | undefined> {
      if (url.pathname === MCP_PATH)
        return serve(request, url).catch((error: unknown) => {
          if (!(error instanceof LaterPartError)) throw error
          const response = partUnavailable(error)
          for (const [name, value] of Object.entries(CORS_HEADERS))
            response.headers.set(name, value)
          return response
        })
      return routes.handle(request, url)
    },
  }
}
