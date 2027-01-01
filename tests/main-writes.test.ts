/**
 * Story 1126: a test that writes to Main itself is about that, says which story takes it on, and is
 * listed in `docs/testing.md`, "Tests that write to Main". The harness stops any other that does.
 */
import { afterEach, expect, test } from 'bun:test'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MAIN_MERGE_ONLY_WORDS } from '@crombolo/content'
import {
  askedAgain,
  BACKOFFICE,
  type Harness,
  type HarnessOptions,
  signedInServer,
  V1,
} from './support/harness.ts'
import { inMain } from './support/in-main.ts'
import { writeToMain } from './support/main-writes.ts'
import { countSecondAsk, testFileIn } from './support/second-asks.ts'

const ROOT = join(import.meta.dir, '..')
/** The stories that take away a change made straight to Main, or what is done with a draft there. */
const TAKEN_ON = ['1123', '1124']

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

test('a route of Crombolo’s own that Main refuses is asked again in a workspace, and counted, only there', async () => {
  const seo = `${BACKOFFICE}/crombolo/api/seo/settings`
  const plain = await site()
  const refused = await plain.put(seo, { siteName: 'Harbour' })
  expect(refused.status).toBe(409)
  expect(await refused.text()).toContain(MAIN_MERGE_ONLY_WORDS)
  expect(askedAgain(plain)).toEqual([])

  const h = await site({ eachPublished: true })
  expect((await h.put(seo, { siteName: 'Harbour' })).status).toBe(200)
  expect(askedAgain(h)).toEqual([`PUT ${seo}`])
  expect((await h.json<{ effective: { siteName: string } }>(seo)).effective.siteName).toBe(
    'Harbour',
  )
  const workspace = await h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Spring' })
  const { key } = (await workspace.json()) as { key: string }
  const there = await h.call(seo, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', 'crombolo-workspace': key },
    body: JSON.stringify({ siteName: 'Spring' }),
  })
  expect(there.status).toBe(200)
  expect(askedAgain(h)).toHaveLength(1)
})

test('one asked again is counted by the test file it is in, where a run counts them', () => {
  expect(
    testFileIn(
      'at call (/app/tests/support/harness.ts:3:1)\n at async (/app/tests/a-b.test.ts:9:2)',
    ),
  ).toBe('a-b.test.ts')
  expect(testFileIn('/app/tests/integration/two.integration.ts')).toBe(
    'integration/two.integration.ts',
  )
  expect(testFileIn('/app/packages/a.ts')).toBeUndefined()
  const dir = mkdtempSync(join(tmpdir(), 'second-asks-'))
  const into = join(dir, 'asks')
  countSecondAsk('asked again: PUT /a', into)
  countSecondAsk('asked again: PUT /b', into)
  expect(readFileSync(into, 'utf8')).toBe(
    'main-writes.test.ts\tasked again: PUT /a\nmain-writes.test.ts\tasked again: PUT /b\n',
  )
  rmSync(dir, { recursive: true, force: true })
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

const texts = (dirs: readonly string[]) =>
  dirs.flatMap((dir) =>
    readdirSync(join(ROOT, dir))
      .filter((name) => /\.tsx?$/.test(name) && name !== 'main-writes.test.ts')
      .map((name) => ({
        file: `${dir}/${name}`,
        text: readFileSync(join(ROOT, dir, name), 'utf8'),
      })),
  )

test('the ways a test has round the rule are used by no more files than they were', () => {
  const all = texts(['tests', 'tests/load', 'tests/support', 'tests/integration', 'tests/browser'])
  const uses = (pattern: RegExp) => all.filter(({ text }) => pattern.test(text)).length
  for (const [what, pattern, most, ends] of [
    ['eachPublished', /eachPublished: true/, 330, 'story 1126'],
    ['undoesPublished', /undoesPublished: true/, 0, 'story 1126'],
    ['setUpPublished', /setUpPublished: true/, 49, 'story 1126'],
    ['aboutMain or writesMain', /(?:writesMain: |aboutMain\()'\d+'/, 88, 'stories 1123 and 1124'],
  ] as const)
    expect(
      uses(pattern),
      `${what} goes with ${ends}: a new test uses inMain (docs/testing.md), and the number here only falls`,
    ).toBeLessThanOrEqual(most)
})

/** What only a release before 0.118.0 could do in Main, which goes with the end of upgrades from before it. */
const BY_AN_EARLIER_RELEASE: Record<string, string> = {
  'change-transfer': 'media moved by hand in Main is in no change, so another site is told of it',
  'import-leaves-what-changed':
    'a page or media moved by hand in Main since an import is asked about',
  'library-folder-recycle-bin': 'a draft in Main beside what is live is kept through a deletion',
  'types-moved-in-main': 'a type a workspace changes was deleted in Main',
  'undo-beside-a-draft': 'a draft in Main beside what is live, and an undo of a later change',
  'undo-deletion-whole-branch': 'a draft in Main of one language comes back with what was deleted',
  'undo-leaves-nothing-out': 'one edit in Main made a page and deleted it',
  'undo-one-after-another':
    'two people saved a page of Main by turns, each in an edit of their own',
  'undo-recycling-whole-branch': 'a draft in Main of one language comes back out of the bin',
}
test('a test that works as an earlier release did says why, and no new one does', () => {
  expect(
    texts(['tests', 'tests/load', 'tests/integration', 'tests/browser'])
      .filter(({ text }) => /(?:leftBy|as)AnEarlierRelease\(/.test(text))
      .map(({ file }) => file.replace(/^tests\/|\.test\.ts$/g, ''))
      .sort(),
  ).toEqual(Object.keys(BY_AN_EARLIER_RELEASE).sort())
})

test('a test about what Main refuses asks it itself, and never through a workspace', () => {
  const about = [
    'covered-in-main',
    'every-change-has-a-place',
    'host-import',
    'import-to-main',
    'kinds-in-main',
    'main-merge-only',
    'without-approval',
    'workflow-skip',
    'writers-to-main',
  ]
  expect(
    about.filter((name) =>
      readFileSync(join(ROOT, 'tests', `${name}.test.ts`), 'utf8').includes('eachPublished: true'),
    ),
  ).toEqual([])
})

test('a test about undoing publishes the undo itself', () => {
  const about = /\/(?:undo-|revert|changes?[-.]|bin-|operation-)|recycle-bin|-undone/
  expect(
    texts(['tests', 'tests/support'])
      .filter(({ file, text }) => about.test(file) && text.includes('undoesPublished: true'))
      .map(({ file }) => file),
  ).toEqual([])
})

test('nothing a site sets lets Main be written: only the server a test makes', () => {
  const named: string[] = []
  for (const file of new Bun.Glob('packages/*/{src,plugin}/**/*.{ts,js}').scanSync(ROOT))
    if (/mainWritten|main-written/.test(readFileSync(join(ROOT, file), 'utf8'))) named.push(file)
  expect(named.sort()).toEqual([
    'packages/server/src/core.ts',
    'packages/server/src/main-written.ts',
    'packages/server/src/node-operations.ts',
    'packages/server/src/server.ts',
  ])
})

test('nor does a package give it to whoever imports one', async () => {
  for (const from of ['@crombolo/server', '@crombolo/crombolo', '@crombolo/crombolo/host'])
    expect(Object.keys(await import(from))).not.toContain('writeMainDirectly')
  const { exports } = await Bun.file(join(ROOT, 'packages/server/package.json')).json()
  expect(JSON.stringify(exports)).not.toContain('main-written')
  expect(JSON.stringify(exports)).not.toContain('*')
})

test('nor does a config that names it, or what a host starts its server with', async () => {
  const named = { mainWritten: () => true } as never
  const h = await site({ asksMain: true, config: named, server: named })
  const refused = await h.put(`${BACKOFFICE}/crombolo/api/seo/settings`, { siteName: 'Harbour' })
  expect(refused.status).toBe(409)
  expect(await refused.text()).toContain(MAIN_MERGE_ONLY_WORDS)
  expect(askedAgain(h)).toEqual([])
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
