/**
 * Story 1126: a test that writes to Main itself is about that, says which story takes it on, and is
 * listed in `docs/testing.md`, "Tests that write to Main". The harness stops any other that does.
 */
import { afterEach, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { type Harness, type HarnessOptions, signedInServer, V1 } from './support/harness.ts'
import { inMain } from './support/in-main.ts'
import { writeToMain } from './support/main-writes.ts'

const ROOT = join(import.meta.dir, '..')
/** The stories that take away a change made straight to Main, or what is done with a draft there. */
const TAKEN_ON = ['1119', '1120', '1122', '1123', '1124']

const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.db.close()
})
const site = async (options: HarnessOptions = {}) => {
  const h = await signedInServer(options)
  open.push(h)
  return h
}
const item = { name: 'Greeting', parent: null, translations: [] }
const names = async (h: Harness) =>
  (await h.json<{ items: Array<{ name: string }> }>(`${V1}/dictionary?take=100`)).items.map(
    (i) => i.name,
  )

test('a write to Main is stopped before it is sent, saying what to do', async () => {
  const h = await site()
  await expect(h.post(`${V1}/dictionary`, item)).rejects.toThrow(/writes to Main.*in-main\.ts/)
  expect(await names(h)).toEqual([])
  await inMain(h, async (main) =>
    expect((await main.post(`${V1}/dictionary`, item)).status).toBe(201),
  )
  expect(await names(h)).toEqual(['Greeting'])
})

test('a site that publishes each change takes one asked of Main through a workspace', async () => {
  const h = await site({ eachPublished: true })
  expect((await h.post(`${V1}/dictionary`, item)).status).toBe(201)
  expect(await names(h)).toEqual(['Greeting'])
  const workspaces = () => h.server.db.q.selectFrom('workspace').select('state').execute()
  expect(await workspaces()).toEqual([{ state: 'merged' }])
  // One refused is answered as it was, and leaves no workspace.
  expect((await h.post(`${V1}/dictionary`, item)).status).toBeGreaterThanOrEqual(400)
  expect(await workspaces()).toEqual([{ state: 'merged' }])
})

test('what is told from other requests is a change a workspace can hold', () => {
  const none = new Headers()
  const id = crypto.randomUUID()
  expect(writeToMain('POST', `${V1}/document`, none)).toBe('PostDocument')
  expect(writeToMain('PUT', `${V1}/document/sort`, none)).toBe('PutDocumentSort')
  expect(writeToMain('PUT', `${V1}/document/${id}?x=1`, none)).toBe('PutDocumentById')
  expect(writeToMain('GET', `${V1}/document/${id}`, none)).toBeUndefined()
  expect(writeToMain('PUT', `${V1}/document/${id}/domains`, none)).toBeUndefined()
  expect(writeToMain('POST', `${V1}/document/validate`, none)).toBeUndefined()
  expect(writeToMain('POST', `${V1}/language`, none)).toBeUndefined()
  const there = new Headers({ 'crombolo-workspace': id })
  expect(writeToMain('POST', `${V1}/document`, there)).toBeUndefined()
})

test('every test that writes to Main names the story that takes it on, and is listed with why', () => {
  const found: string[] = []
  for (const dir of ['tests', 'tests/load', 'tests/support'])
    for (const name of readdirSync(join(ROOT, dir)).filter((n) => /\.tsx?$/.test(n))) {
      const text = readFileSync(join(ROOT, dir, name), 'utf8')
      const stories = new Set(
        [...text.matchAll(/(?:writesMain: |aboutMain\()'(\d+)'/g)].map((m) => m[1] as string),
      )
      if (name !== 'main-writes.test.ts')
        for (const story of stories) found.push(`${dir}/${name} | ${story}`)
    }
  const doc = readFileSync(join(ROOT, 'docs', 'testing.md'), 'utf8')
  const start = doc.indexOf('### Tests that write to Main')
  const listed = [
    ...doc
      .slice(start, doc.indexOf('\n## ', start))
      .matchAll(/^\| `([^`]+)` \| `(\d+)` \| (.{10,}) \|$/gm),
  ].map((m) => `${m[1]} | ${m[2]}`)
  expect(found.filter((row) => !TAKEN_ON.includes(row.split(' | ')[1] as string))).toEqual([])
  expect(listed.sort(), 'docs/testing.md, "Tests that write to Main"').toEqual(found.sort())
})
