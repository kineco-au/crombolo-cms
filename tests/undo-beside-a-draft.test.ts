/**
 * Story 1119: a page an earlier release left a draft beside what is live. The undo of a change to it
 * puts back what was live, as Main holds no drafts, and the draft is among the page's versions.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { DocumentRepository, NodeRepository } from '@crombolo/data'
import { pageHistory, pageVersion } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { asAnEarlierRelease } from './support/earlier-release.ts'
import { BACKOFFICE } from './support/harness.ts'
import { undo } from './support/undone.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`
let s: OperationsSite
afterEach(() => s.close())

const newest = async () =>
  (await s.read<{ items: Array<{ id: string }> }>(`${CHANGES}?skip=0&take=1`)).items[0]
    ?.id as string
/** The names of the versions its history lists, newest first. */
const versionsOf = async (kind: 'document' | 'element', key: string) => {
  const versions = await s.db.q
    .selectFrom('content_version as v')
    .innerJoin('node as n', 'n.id', 'v.node_id')
    .select(['v.id', 'v.text'])
    .where('n.unique_id', '=', key)
    .where('v.workspace_id', 'is', null)
    .orderBy('v.id', 'desc')
    .execute()
  if (kind === 'element') return versions.map((v) => v.text)
  const listed = (await pageHistory(s.db, key))?.versions ?? []
  return Promise.all(listed.map(async ({ id }) => (await pageVersion(s.db, id))?.name))
}

describe(`an undo beside a draft of an earlier release (${dialectUnderTest}, story 1119)`, () => {
  const DOES = {
    'changed and published': async (key: string) => {
      const here = await s.opened()
      await s.change('document', key, 'New', here)
      await s.publishing(here, ['publishes-shared-draft'])
    },
    'moved to the recycle bin': (key: string) =>
      s.ok('PUT', `/document/${key}/move-to-recycle-bin`),
    'deleted for good': (key: string) => s.ok('DELETE', `/document/${key}`),
  } as const
  for (const [what, does] of Object.entries(DOES))
    test(`${what}: what was live is back, and the draft is named and in its versions`, async () => {
      s = await operationsSite()
      const key = await s.make('document', 'Live')
      await asAnEarlierRelease(s.h, () => s.change('document', key, 'Waiting'))
      expect(await versionsOf('document', key)).toContain('Waiting')
      await does(key)

      const change = await newest()
      const preview = await s.read<{ notBack: Array<{ name: string; what: string }> }>(
        `${CHANGES}/${change}/revert`,
      )
      const { change: made, notBack } = await undo(s.h, change)
      expect(notBack).toEqual(preview.notBack)
      expect(notBack).toMatchObject([{ what: 'draft' }])
      await s.publishing(made?.key as string)
      expect((await s.standing())[key]?.served?.name).toBe('Live')
      const node = await new NodeRepository(s.db).byKey(key)
      expect(node?.trashed).toBe(false)
      expect((await new DocumentRepository(s.db).byKey(key))?.published).toBe(true)
      expect(await versionsOf('document', key)).toContain('Waiting')
    })
})

describe(`Main with no draft beside what is live (${dialectUnderTest}, story 1119)`, () => {
  /** Each thing a person does that could leave one, asked of the site as 0.118.0 takes it. */
  test('an earlier version put back is live, and its undo puts back the one after it', async () => {
    s = await operationsSite()
    const key = await s.make('document', 'First')
    await s.change('document', key, 'Second')
    await s.change('document', key, 'Third')
    const versions = (await pageHistory(s.db, key))?.versions ?? []
    let second: string | undefined
    for (const { id } of versions)
      if ((await pageVersion(s.db, id))?.name === 'Second') second ??= id
    await s.ok('POST', `/document-version/${second}/rollback`)
    const stands = async () => [
      (await new NodeRepository(s.db).byKey(key))?.text,
      (await s.standing())[key]?.served?.name,
    ]
    expect(await stands()).toEqual(['Second', 'Second'])
    const { change } = await undo(s.h, await newest())
    await s.publishing(change?.key as string)
    expect(await stands()).toEqual(['Third', 'Third'])
  })
})
