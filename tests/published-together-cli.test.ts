/** Story 967 from the command line: `workspace publish "A,B"` says what one undoes of the other. */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { BACKOFFICE, V1 } from './support/harness.ts'
import { type HostedContent, hostedContent } from './support/hosted-content.ts'

let site: HostedContent
beforeAll(async () => {
  site = await hostedContent({ workspaces: true })
}, 60_000)
afterAll(() => site?.close())

test('two that undo each other are refused together, in a dry run and with --yes', async () => {
  const ran = async (...args: string[]) => {
    const out = await site.run(...args)
    expect(out.code, out.err).toBe(0)
    return out
  }
  await ran('content', 'new', '/Hours', '--type', 'contentPage', '--set', 'title=Nine', '--publish')
  const items = await site.h.json<{ items: Array<{ id: string }> }>(
    `${V1}/tree/document/root?skip=0&take=10`,
  )
  const page = items.items[0]?.id as string
  const opened = async (name: string) =>
    (
      (await (await site.h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name })).json()) as {
        key: string
      }
    ).key
  const inside = async (workspace: string, method: string, path: string, body?: unknown) => {
    const answer = await site.h.call(`${V1}${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'crombolo-workspace': workspace },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    expect(answer.status, await answer.clone().text()).toBe(200)
  }
  const [edits, deletes] = [await opened('Edits'), await opened('Tidy')]
  const now = await site.h.json<Record<string, unknown>>(`${V1}/document/${page}`)
  await inside(edits, 'PUT', `/document/${page}`, {
    ...now,
    values: [{ alias: 'title', culture: null, segment: null, value: 'Ten' }],
  })
  await inside(deletes, 'DELETE', `/document/${page}`)

  for (const flag of ['--dry-run', '--yes']) {
    const out = await site.run(
      'workspace',
      'publish',
      'Edits,Tidy',
      flag,
      '--accept-lossy',
      'page-deleted',
    )
    expect(out.code, `${out.out}${out.err}`).not.toBe(0)
    expect(out.out).toContain('In "Tidy": once "Edits" is published, "Hours" was changed in Main')
  }
  const left = await site.h.json<{ values: Array<{ value: unknown }> }>(`${V1}/document/${page}`)
  expect(left.values.map((v) => v.value)).toContain('Nine')
}, 60_000)
