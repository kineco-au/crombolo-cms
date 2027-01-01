/** Story 1028: while editing is paused nothing an editor does writes, wherever it is done. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { typeTemplateKey } from '@crombolo/core'
import { currentSchemaState, type Db, pauseWrites, resumeWrites } from '@crombolo/data'
import { loadSchemaDirectory } from '@crombolo/schema'
import { dialectUnderTest } from './support/db.ts'
import { kindOf } from './support/operation-pairs.ts'
import { type ItemKind, reasonOf, stateOf } from './support/operation-rules.ts'
import {
  changesOf,
  closeChanges,
  noteBinned,
  publishedAtOnce,
  reverted,
  type SequenceSite,
  sequenceSite,
  TREES,
} from './support/operation-site.ts'
import {
  linesOf,
  TEMPLATED,
  TYPE_OPERATIONS,
  type TypeSite,
  typeSite,
} from './support/operation-type-pairs.ts'
import { inItsOwnWorkspace, OPERATIONS, type Place, RESTORES } from './support/operations.ts'
import { type OperationsSite, WORKSPACES } from './support/workspace-operations.ts'
import { until } from './support/workspace-routes.ts'

/** What a server writes of itself, whether or not anybody edits, and the last number a row was given. */
const OWN = /^(sqlite_sequence|server|audit_log|.*_fts.*|.*search.*|.*session.*|.*token.*)$/

/** Every row there is, by table. */
async function rowsOf(db: Db): Promise<Map<string, string>> {
  const tables = await db.query<{ name: string }>(
    db.dialect.name === 'postgres'
      ? "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'"
      : "SELECT name FROM sqlite_master WHERE type = 'table'",
  )
  const out = new Map<string, string>()
  for (const { name } of tables)
    if (!OWN.test(name)) {
      const rows = await db.query(`SELECT * FROM "${name}"`)
      out.set(
        name,
        rows
          .map((row) => JSON.stringify(row))
          .sort()
          .join('\n'),
      )
    }
  return out
}

/**
 * Waits until the site is at the version of its files: a save raises it in the file, and the server
 * records it a moment later, as it watches them. That is the end of the save and not a write of its own.
 */
async function fileTakenIn(s: OperationsSite): Promise<void> {
  const { set } = loadSchemaDirectory(s.h.server.config.schemaDir)
  await until(async () => (await currentSchemaState(s.db)).version === set.version)
}

/** Does it while editing is paused: what was wrong with that, if anything. */
async function whilePaused(s: OperationsSite, does: () => Promise<Response>): Promise<string[]> {
  const before = await rowsOf(s.db)
  // A command says why it stopped, where a request is answered.
  const answer = await does().catch((error: Error) =>
    Response.json({ message: error.message }, { status: 409 }),
  )
  const after = await rowsOf(s.db)
  const wrote = [...after].flatMap(([table, rows]) => (rows === before.get(table) ? [] : [table]))
  const reason = await reasonOf(answer)
  return [
    ...(wrote.length > 0 ? [`wrote ${wrote.join(', ')}`] : []),
    ...(answer.status < 300
      ? ['was not refused']
      : /Editing is paused|folder is not empty/.test(reason)
        ? []
        : [`was answered ${answer.status} ${reason}`]),
  ]
}

const PLACES: readonly Place[] = ['published', 'a workspace']

for (const tree of TREES)
  for (const place of PLACES)
    describe(`${tree} in ${place} while editing is paused (${dialectUnderTest}, story 1028)`, () => {
      let s: SequenceSite
      let workspace: string | undefined
      let change: string

      beforeAll(async () => {
        s = await sequenceSite(tree)
        const kind = kindOf(tree, 'branch')
        const before = await stateOf(s)
        const run = async (operation: string, key: string, of: ItemKind, there = workspace) => {
          const now = await stateOf(s, there)
          const { answer } = await (OPERATIONS[operation] as (typeof OPERATIONS)[string]).run({
            s,
            key,
            kind: of,
            now,
            ...(there ? { workspace: there, main: before } : {}),
          })
          expect(`${operation} ${answer.status} ${await reasonOf(answer)}`).toMatch(/ 20\d /)
        }
        const { spare, deep, below } = s.keys
        // In the bin, for what is done there, and a change to undo.
        await run('bin', spare, kind)
        noteBinned(s, before, await stateOf(s))
        change = (await changesOf(s))[0] as string
        await closeChanges(s)
        if (place === 'published') {
          // Down, for what is published there.
          if (tree !== 'media')
            await s.ok('PUT', `/${kindOf(tree, 'leaf')}/${deep}/unpublish`, { cultures: null })
          return closeChanges(s)
        }
        workspace = await s.opened('Here')
        const own = tree === 'library' ? 'element' : kind
        await run('change', tree === 'library' ? deep : below, own)
        if (tree !== 'media') await run('unpublish', deep, own)
      }, 120_000)
      afterAll(() => s?.close())

      const kinds = tree === 'library' ? (['branch', 'leaf'] as const) : (['branch'] as const)
      for (const subject of kinds)
        for (const [name, operation] of Object.entries(OPERATIONS)) {
          const kind = kindOf(tree, subject)
          if (operation.not?.(kind, place, true)) continue
          if (name === 'undo' && tree === 'media' && place === 'published') continue
          if (name === 'undo' && subject === 'leaf' && place === 'published') continue
          if (RESTORES.has(name) && subject === 'leaf') continue
          test(`${kind}: ${operation.says}`, async () => {
            const { item, spare, deep, below } = s.keys
            const leaf = subject === 'leaf' || name === 'publish'
            const key = RESTORES.has(name)
              ? spare
              : leaf
                ? deep
                : name === 'undo' && place === 'a workspace'
                  ? below
                  : item
            const main = await stateOf(s)
            const now = workspace ? await stateOf(s, workspace) : main
            await pauseWrites(s.db, { reason: 'a restore' })
            const wrong = await whilePaused(s, async () => {
              const aim = { s, key, kind, now, change, ...(workspace ? { main } : {}) }
              const does = (there = workspace) =>
                operation.run({ ...aim, ...(there ? { workspace: there } : {}) })
              const own = !workspace && inItsOwnWorkspace(name, kind, now.get(key))
              return (await (own ? publishedAtOnce(s, does) : does())).answer
            })
            await resumeWrites(s.db)
            expect(wrong).toEqual([])
          }, 60_000)
        }

      if (place === 'published')
        for (const [says, path] of [
          ['one deleted from the bin', () => `/${s.keys.spare}`],
          ['the bin emptied', () => ''],
        ] as const)
          test(says, async () => {
            const at = tree === 'pages' ? 'document' : tree === 'media' ? 'media' : 'element'
            const one = tree === 'library' && path() !== '' ? 'element/folder' : at
            await pauseWrites(s.db, { reason: 'a restore' })
            const wrong = await whilePaused(s, () =>
              s.send('DELETE', `/recycle-bin/${one}${path()}`),
            )
            await resumeWrites(s.db)
            expect(wrong).toEqual([])
          }, 60_000)
    })

for (const place of PLACES)
  describe(`types in ${place} while editing is paused (${dialectUnderTest}, story 1028)`, () => {
    for (const [name, operation] of Object.entries(TYPE_OPERATIONS))
      test(operation.says, async () => {
        const of = TEMPLATED.includes(name) ? 'with a template' : 'unused'
        const t: TypeSite = await typeSite(of)
        const { s } = t
        try {
          const workspace = place === 'published' ? undefined : await s.opened('Here')
          const first = name === 'undo' ? 'rename' : operation.needs
          if (first) {
            const before = await linesOf(t, workspace)
            const done = await TYPE_OPERATIONS[first]?.run(t, before, workspace)
            expect(done?.status).toBeLessThan(300)
          }
          const [change] = await changesOf(s)
          await closeChanges(s)
          const files = workspace
            ? (
                await s.read<{ changes: Array<{ path: string }> }>(
                  `${WORKSPACES}/${workspace}/files`,
                )
              ).changes
            : []
          const now = await linesOf(t, workspace)
          expect(now.has('the template')).toBe(TEMPLATED.includes(name))
          await fileTakenIn(s)
          await pauseWrites(s.db, { reason: 'a restore' })
          const wrong = await whilePaused(s, () =>
            name !== 'undo'
              ? operation.run(t, now, workspace)
              : workspace
                ? s.send('DELETE', `${WORKSPACES}/${workspace}/changes`, { path: files[0]?.path })
                : reverted(s, change as string),
          )
          expect(wrong).toEqual([])
          expect(await linesOf(t, workspace)).toEqual(now)
        } finally {
          await s.close()
        }
      }, 60_000)
  })

/** Story 1239: what the Management API writes of the site's code and words, by where it is asked. */
const FILES: ReadonlyArray<[string, string, string, string]> = [
  ['a stylesheet', 'stylesheet', 'paused.css', 'p { color: red }'],
  ['a script', 'script', 'paused.js', 'export const one = 1'],
  ['a component', 'partial-view', 'paused.tsx', 'export default () => <p>Part</p>'],
]
for (const place of PLACES)
  describe(`code and words in ${place} while editing is paused (${dialectUnderTest}, story 1239)`, () => {
    let t: TypeSite
    let workspace: string | undefined
    let word: string
    const template = () => `/template/${typeTemplateKey(t.type)}`

    beforeAll(async () => {
      t = await typeSite('with a template')
      const { s } = t
      workspace = place === 'published' ? undefined : await s.opened('Here')
      for (const [, path, name, content] of FILES)
        await s.ok('POST', `/${path}`, { name, content, parent: null }, workspace)
      word = s.keyOf(
        await s.ok(
          'POST',
          '/dictionary',
          { name: 'Kept', parent: null, translations: [] },
          workspace,
        ),
      )
      await closeChanges(s)
      await fileTakenIn(s)
      await pauseWrites(s.db, { reason: 'a restore' })
    }, 60_000)
    afterAll(() => t?.s.close())

    const refused = (says: string, asked: () => [string, string, unknown?]) =>
      test(says, async () => {
        const [method, path, body] = asked()
        const wrong = await whilePaused(t.s, () => t.s.send(method, path, body, workspace))
        expect(wrong).toEqual([])
      })

    refused('its template saved', () => [
      'PUT',
      template(),
      { name: 'kept', alias: 'kept', content: 'export default () => <p>New</p>' },
    ])
    refused('its template deleted', () => ['DELETE', template()])
    for (const [says, path, name, content] of FILES) {
      const at = `/${path}/${encodeURIComponent(`/${name}`)}`
      refused(`${says} made`, () => [
        'POST',
        `/${path}`,
        { name: `new-${name}`, content, parent: null },
      ])
      refused(`${says} saved`, () => ['PUT', at, { content: `${content}\n` }])
      refused(`${says} renamed`, () => ['PUT', `${at}/rename`, { name: `other-${name}` }])
      refused(`${says} deleted`, () => ['DELETE', at])
    }
    refused('a dictionary item made', () => [
      'POST',
      '/dictionary',
      { name: 'New', parent: null, translations: [] },
    ])
    refused('a dictionary item saved', () => [
      'PUT',
      `/dictionary/${word}`,
      { name: 'Other', translations: [] },
    ])
    refused('a dictionary item moved', () => ['PUT', `/dictionary/${word}/move`, { target: null }])
    refused('a dictionary item deleted', () => ['DELETE', `/dictionary/${word}`])
    refused('a language made', () => [
      'POST',
      '/language',
      {
        name: 'French',
        isoCode: 'fr',
        isDefault: false,
        isMandatory: false,
        fallbackIsoCode: null,
      },
    ])
  })
