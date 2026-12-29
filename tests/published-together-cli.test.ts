/** Story 967 from the command line: `workspace publish "A,B"` says what one undoes of the other. */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { BACKOFFICE, V1 } from './support/harness.ts'
import { type HostedContent, hostedContent } from './support/hosted-content.ts'
import { timeHeldInWorkspace } from './support/page-times.ts'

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

test('a release says what one of its workspaces changes of the other, to accept or to know (story 1027)', async () => {
  const ok = async (...args: string[]) => {
    const out = await site.run(...args)
    expect(out.code, `${args.join(' ')}\n${out.out}${out.err}`).toBe(0)
    return out.out
  }
  for (const path of ['/First', '/Last'])
    await ok('content', 'new', path, '--type', 'contentPage', '--set', 'title=Here', '--publish')
  const { items } = await site.h.json<{
    items: Array<{ id: string; variants: Array<{ name: string }> }>
  }>(`${V1}/tree/document/root?skip=0&take=10`)
  const pages = items.map((i) => i.id)
  const first = items.find((i) => i.variants[0]?.name === 'First')?.id as string
  const keys: string[] = []
  for (const [n, name] of ['Spring', 'Sale'].entries()) {
    const answer = await site.h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name })
    const { key } = (await answer.json()) as { key: string }
    keys.push(key)
    const order = n === 0 ? [...pages].reverse() : [...pages.slice(1), pages[0]]
    const sorted = await site.h.call(`${V1}/document/sort`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'crombolo-workspace': key },
      body: JSON.stringify({
        parent: null,
        sorting: order.map((id, sortOrder) => ({ id, sortOrder })),
      }),
    })
    expect(sorted.status, await sorted.clone().text()).toBe(200)
    const at = new Date(Date.now() + (n + 50) * 3_600_000)
    await timeHeldInWorkspace(site.db, key, first, at, null, 'unpublish')
  }
  await ok('release', 'new', 'Launch', '--add', 'Spring,Sale')
  const publish = ['release', 'publish', 'Launch']
  const refused = await site.run(...publish, '--dry-run')
  expect(refused.code).not.toBe(0)
  expect(refused.out).toContain('Sale: once "Spring" is published, "First": its schedule')
  const accept = ['--accept-lossy', 'schedule-changed']
  const order = 'once "Spring" is published, the order of what is at the top level was changed'
  expect(await ok(...publish, ...accept, '--dry-run')).toContain(order)
  expect(await ok(...publish, ...accept, '--yes')).toContain(order)
}, 60_000)
