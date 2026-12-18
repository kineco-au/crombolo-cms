/**
 * The MCP server itself, the same over stdio and over HTTP: it lists the tools
 * it is given and answers a call through `call`, which runs the command.
 */
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import type { RunResult } from './run.ts'
import { argvFor, type Tool, ToolInputError } from './tools.ts'

export interface McpServerOptions {
  name: string
  version: string
  tools: readonly Tool[]
  /** Runs a tool's command line, `argvFor`'s, and answers with its JSON or error. */
  call: (tool: Tool, argv: string[], client: { name?: string }) => Promise<RunResult>
}

/** A tool's answer: its JSON as text and, for an object, as structured content too. */
export function toolResult(tool: Tool, result: RunResult) {
  if (!result.ok)
    return {
      isError: true,
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify({
            error: {
              kind: result.kind,
              message: result.message,
              ...(result.hint ? { hint: result.hint } : {}),
            },
          }),
        },
      ],
    }
  const structured =
    tool.outputSchema &&
    typeof result.json === 'object' &&
    result.json !== null &&
    !Array.isArray(result.json)
      ? { structuredContent: result.json as Record<string, unknown> }
      : {}
  return { content: [{ type: 'text' as const, text: result.text || '{}' }], ...structured }
}

export function createMcpServer(options: McpServerOptions): Server {
  const server = new Server(
    { name: options.name, version: options.version },
    { capabilities: { tools: {} } },
  )
  const byName = new Map(options.tools.map((tool) => [tool.name, tool]))
  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: options.tools.map((tool) => ({
      name: tool.name,
      title: tool.annotations.title,
      description: tool.description,
      inputSchema: tool.inputSchema as { type: 'object' },
      ...(tool.outputSchema ? { outputSchema: tool.outputSchema as { type: 'object' } } : {}),
      annotations: tool.annotations,
    })),
  }))
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const tool = byName.get(request.params.name)
    if (!tool)
      return toolResult(tool as never, {
        ok: false,
        kind: 'not_found',
        message: `No tool is called ${request.params.name}.`,
      })
    let argv: string[]
    try {
      argv = argvFor(tool, (request.params.arguments ?? {}) as Record<string, unknown>)
    } catch (error) {
      if (!(error instanceof ToolInputError)) throw error
      return toolResult(tool, { ok: false, kind: 'usage', message: error.message })
    }
    return toolResult(
      tool,
      await options.call(tool, argv, { name: server.getClientVersion()?.name }),
    )
  })
  return server
}

/** Serves over stdin and stdout until the client goes. */
export async function serveStdio(options: McpServerOptions): Promise<void> {
  const server = createMcpServer(options)
  const closed = new Promise<void>((resolve) => {
    server.onclose = () => resolve()
  })
  await server.connect(new StdioServerTransport())
  await closed
}

/**
 * Answers one HTTP request statelessly: a new server and transport for each, as a
 * site may run on several machines and every call carries its own sign-in.
 */
export async function answerHttp(request: Request, options: McpServerOptions): Promise<Response> {
  const server = createMcpServer(options)
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })
  await server.connect(transport)
  try {
    return await transport.handleRequest(request)
  } finally {
    await server.close().catch(() => {})
  }
}
