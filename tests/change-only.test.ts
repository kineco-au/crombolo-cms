/**
 * Story 1148: what is done in one step makes a change with no workspace: in no list of workspaces,
 * published, scheduled, sent and discarded as one, and made a workspace when asked. docs/changes.md.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { WorkspaceRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import type { Harness } from './support/harness.ts'
import { closeSites, type Site, site, WORKSPACES } from './support/waiting-workspaces.ts'

setDefaultTimeout(60_000)
afterEach(closeSites, 30_000)

interface Row {
  key: string
  name: string
  changeOnly?: boolean
}
const listed = async (who: Harness) =>
  (await who.json<{ items: Row[] }>(WORKSPACES)).items.slice(1)

/** A change staged from another site, as a server of any release writes it. */
async function staged(s: Site, name: string, pages: Array<[string, string]>, key = name) {
  const workspace = await s.workspace(name, pages)
  const repo = new WorkspaceRepository(s.db)
  const { id } = (await repo.byKey(workspace)) as { id: number }
  await repo.setStaged(id, [{ key: `change-${key}`, name }])
  return workspace
}

describe(`a change staged from another site (${dialectUnderTest})`, () => {
  test('is marked as only a change, and takes no name from a workspace', async () => {
    const s = await site()
    const { editor } = s.people
    const note = await s.page('note', 'Note')
    const key = await staged(s, 'Spring', [[note, 'Note again']])
    const work = await s.workspace('Work', [])
    expect((await listed(editor)).map((w) => [w.key, w.changeOnly === true])).toEqual([
      [work, false],
      [key, true],
    ])
    const opened = await s.ok(
      await s.call(editor, 'POST', WORKSPACES, { name: 'Spring', free: true }),
      201,
    )
    expect(((await opened.json()) as Row).name).toBe('Spring')
    await s.ok(await s.call(editor, 'PATCH', `${WORKSPACES}/${work}`, { name: 'spring 2' }))
  })

  test('is given a name of its own once it is a workspace to work in', async () => {
    const s = await site()
    const note = await s.page('note', 'Note')
    const key = await staged(s, 'Spring', [[note, 'Note again']])
    await s.workspace('Spring', [])
    const edited = await s.ok(await s.call(s.admin, 'POST', `${WORKSPACES}/${key}/editable`, {}))
    expect(await edited.json()).toMatchObject({ key, name: 'Spring 2', changeOnly: false })
  })
})
