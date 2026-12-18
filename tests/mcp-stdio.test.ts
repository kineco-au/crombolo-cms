/**
 * Story 643: `crombolo mcp` over stdio, through a real MCP client — it lists
 * the set's tools with their hints, and a call answers as the command would,
 * here a refusal, as no site is in the folder. A read and a change against a
 * running site are in `tests/integration/cli-site.integration.ts`.
 */
import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const BIN = join(import.meta.dir, '../packages/cli/bin/crombolo.ts')
const folder = mkdtempSync(join(tmpdir(), 'crombolo-mcp-'))
afterAll(() => rmSync(folder, { recursive: true, force: true }))

async function connect(...args: string[]) {
  const client = new Client({ name: 'a test agent', version: '1.0.0' })
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  )
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [BIN, 'mcp', ...args],
      cwd: folder,
      env,
      stderr: 'ignore',
    }),
  )
  return client
}

describe('crombolo mcp, on stdio', () => {
  test('lists the set’s tools, marked as the commands are', async () => {
    const client = await connect('--tools', 'read')
    try {
      const { tools } = await client.listTools()
      expect(tools.length).toBeGreaterThan(50)
      expect(tools.every((tool) => tool.annotations?.readOnlyHint === true)).toBe(true)
      const show = tools.find((tool) => tool.name === 'content_show')
      expect(show?.inputSchema.required).toEqual(['page'])
      expect(tools.some((tool) => tool.name === 'backup')).toBe(false)
    } finally {
      await client.close()
    }
  }, 60_000)

  test('offers pages and media by default, and answers a call as the command line would', async () => {
    const client = await connect()
    try {
      const { tools } = await client.listTools()
      const remove = tools.find((tool) => tool.name === 'content_delete')
      expect(remove?.annotations).toMatchObject({ destructiveHint: true, readOnlyHint: false })
      expect(tools.some((tool) => tool.name === 'types_new')).toBe(false)
      const refused = await client.callTool({ name: 'content_show', arguments: { page: '/' } })
      expect(refused.isError).toBe(true)
      const said = JSON.parse((refused.content as Array<{ text: string }>)[0]?.text ?? '{}') as {
        error: { kind: string; message: string }
      }
      expect(said.error.kind).toBeString()
      expect(said.error.message.length).toBeGreaterThan(0)
      const wrong = await client.callTool({ name: 'content_show', arguments: { nope: 1 } })
      expect(wrong.isError).toBe(true)
      expect(JSON.stringify(wrong.content)).toContain('usage')
    } finally {
      await client.close()
    }
  }, 60_000)
})
