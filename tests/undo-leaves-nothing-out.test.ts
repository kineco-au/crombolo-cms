/** Story 1018: an undo puts back all of a change, or says what it leaves. */

import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import {
  asMainWriter,
  ChangeRepository,
  ContentAppliedRepository,
  NodeRepository,
  type NodeRow,
  WorkspaceRepository,
} from '@crombolo/data'
import { pageHistory, pageVersion } from '@crombolo/server'
import { type ContentSet, exportBundle, importBundle, revertRun } from '@crombolo/transfer'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { deletedOut, takenOut } from './support/out-of-the-bin.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`
let s: OperationsSite
afterEach(() => s.close())

const node = (key: string) => new NodeRepository(s.db).byKey(key)
async function where(key: string) {
  const at = await node(key)
  if (!at) return undefined
  const above = at.parentId > 0 ? await new NodeRepository(s.db).byId(at.parentId) : undefined
  return above?.key ?? (at.trashed ? 'bin' : null)
}
const newest = async () =>
  (await s.read<{ items: Array<{ id: string }> }>(`${CHANGES}?skip=0&take=1`)).items[0]
    ?.id as string
interface Undone {
  revertId: string
  workspace?: string
  undoWorkspace?: { key: string }
  left: string[]
  notBack: Array<{ name: string; what: string }>
}
const undone = async (id: string, body: object = {}) =>
  (await (await s.ok('POST', `${CHANGES}/${id}/revert`, body)).json()) as Undone
const live = async (kind: 'document' | 'element', name: string, parent: string | null = null) => {
  const key = await s.make(kind, name, parent)
  await s.ok('PUT', `/${kind}/${key}/publish`, { publishSchedules: [{ culture: null }] })
  return key
}
const bundleOf = async (key: string) =>
  (
    await exportBundle(s.db, {
      roots: [(await node(key)) as NodeRow],
      asGiven: [key],
      descendants: false,
      snapshot: 'published',
      blueprints: false,
      withBlobs: false,
      siteName: 'Source',
      nodeId: 'source',
    })
  ).set as ContentSet
const imported = async (set: ContentSet) => {
  const done = await asMainWriter({ goesAhead: true, silent: true, since: new Date() }, () =>
    importBundle(s.db, set, { publish: true, resolveAll: 'take-bundle' }),
  )
  expect(done.runId, JSON.stringify(done.check.outstanding)).toBeDefined()
  return done.runId as string
}
const reverted = async (run: string) => {
  const done = await revertRun(s.db, run, { nodeId: 'test', mayOpen: 'everyone' })
  expect(done.runId, JSON.stringify(done.check.outstanding)).toBeDefined()
  return done.runId as string
}

describe(`an undo leaves nothing out unsaid (${dialectUnderTest}, story 1018)`, () => {
  test('site revert moves a page an import moved back to where it was', async () => {
    s = await operationsSite()
    const [first, second] = [await live('document', 'First'), await live('document', 'Second')]
    const page = await live('document', 'Page', first)
    const set = await bundleOf(page)
    await s.ok('PUT', `/document/${page}/move`, { target: { id: second } })
    const run = await imported(set)
    expect(await where(page)).toBe(first)
    const back = await reverted(run)
    expect(await where(page)).toBe(second)
    await reverted(back)
    expect(await where(page)).toBe(first)
  })

  test('a blueprint an undo deleted comes back when that undo is undone', async () => {
    s = await operationsSite()
    const workspace = await s.opened()
    const blueprint = await s.make('document-blueprint', 'Offer', null, workspace)
    await s.publishing(workspace)
    const undo = await undone(await newest())
    expect(await s.status(`/document-blueprint/${blueprint}`)).toBe(404)
    await undone(undo.revertId)
    expect((await s.seen('document-blueprint')).map(({ name }) => name)).toEqual(['Offer'])
  })

  test('reopened, a change brings each kind of thing it changed', async () => {
    s = await operationsSite()
    const [here, there] = [await live('document', 'Here'), await live('document', 'There')]
    const [text, moves] = [
      await live('document', 'Text', here),
      await live('document', 'Moves', here),
    ]
    const goes = await live('document', 'Goes', here)
    const [one, two] = [await live('document', 'One', there), await live('document', 'Two', there)]
    const picture = await s.make('media', 'Pictures')
    const promo = await live('element', 'Promo')
    const old = await live('element', 'Old')

    const workspace = await s.opened()
    await s.change('document', text, 'Text changed', workspace)
    await s.ok('PUT', `/document/${moves}/move`, { target: { id: there } }, workspace)
    await s.ok('PUT', `/document/${goes}/move-to-recycle-bin`, undefined, workspace)
    await s.ok(
      'PUT',
      '/document/sort',
      { parent: { id: there }, sorting: [two, one].map((id, sortOrder) => ({ id, sortOrder })) },
      workspace,
    )
    const added = await s.make('document', 'Added', here, workspace)
    await s.change('media', picture, 'Pictures changed', workspace)
    await s.change('element', promo, 'Promo changed', workspace)
    await s.ok('PUT', `/element/${old}/move-to-recycle-bin`, undefined, workspace)
    const all = async () => ({
      pages: await s.seen('document'),
      media: await s.seen('media'),
      library: await s.seen('element'),
      live: await s.standing(),
    })
    const before = await all()
    await s.publishing(workspace)
    const after = await all()
    expect(after).not.toEqual(before)

    const done = await undone(await newest(), { toWorkspace: true })
    expect(await all()).toEqual(before)
    expect(done.left).toEqual([])
    await s.publishing(done.workspace as string)
    expect(await all()).toEqual(after)
    expect(await where(added)).toBe(here)
    expect(await where(goes)).toBe('bin')
  })

  test('reopened, what a workspace can’t hold is said', async () => {
    s = await operationsSite()
    const shelf = crypto.randomUUID()
    await s.ok('POST', '/element/folder', { id: shelf, name: 'Shelf', parent: null })
    await live('element', 'Winter', shelf)
    await s.ok('PUT', `/element/folder/${shelf}/move-to-recycle-bin`)
    const done = await undone(await newest(), { toWorkspace: true })
    expect(await where(shelf)).toBe(null)
    expect(done.workspace).toBeDefined()
    expect(done.left.join(' ')).toContain('Shelf')
  })

  test('imports undone newest first each leave what the one before them brought to compare with', async () => {
    s = await operationsSite()
    const page = await live('document', 'Page')
    const applied = new ContentAppliedRepository(s.db)
    const remembered = async () => (await applied.byKeys([page])).get(page)?.names['']
    const sets: Array<[string, ContentSet]> = []
    for (const name of ['One', 'Two', 'Three', 'Four', 'Page']) {
      await s.change('document', page, name)
      await s.ok('PUT', `/document/${page}/publish`, { publishSchedules: [{ culture: null }] })
      if (name !== 'Page') sets.push([name, await bundleOf(page)])
    }
    const runs: string[] = []
    for (const [name, set] of sets) {
      runs.push(await imported(set))
      expect(await remembered()).toBe(name)
    }
    for (const name of ['Three', 'Two', 'One', undefined]) {
      await reverted(runs.pop() as string)
      expect(await remembered()).toBe(name)
    }
  })

  test('two people’s open edits of the same two files are undone one after the other', async () => {
    s = await operationsSite()
    const changes = new ChangeRepository(s.db)
    const edit = async (who: string, path: string, before: string, after: string) => {
      await Bun.sleep(5)
      return changes.recordEdit(who, { path, kind: 'file-changed', class: 'none', before, after })
    }
    const [ada, bob] = [crypto.randomUUID(), crypto.randomUUID()]
    const [one, two] = ['stylesheets/one.css', 'stylesheets/two.css']
    const made = new Set([
      await edit(ada, one, 'a', 'b'),
      await edit(bob, two, 'a', 'b'),
      await edit(ada, two, 'b', 'c'),
      await edit(bob, one, 'b', 'c'),
    ])
    const later = new Map<string, string[]>()
    for (const id of made)
      later.set(id, [...new Set((await changes.laterTouching(id)).map((l) => l.changeId))])
    for (const [id, over] of later)
      for (const each of over)
        expect(later.get(each), 'each in the way of the other').not.toContain(id)
    // Each file's texts follow on: what one edit left is what the next found.
    for (const path of [one, two]) {
      const items = (await Promise.all([...made].map((id) => changes.itemsOf(id))))
        .flat()
        .filter((i) => i.path === path)
      expect(items.map(({ before, after }) => `${before}${after}`)).toEqual(['ab', 'bc'])
    }
  })

  test('a page made and binned in one edit stays in the bin when that is undone', async () => {
    aboutMain('1119')
    s = await operationsSite()
    const page = await s.make('document', 'Notes')
    const below = await s.make('document', 'Below', page)
    await s.ok('PUT', `/document/${page}/move-to-recycle-bin`)
    await undone(await newest())
    expect(await where(page)).toBe('bin')
    expect(await where(below)).toBe(page)
  })

  for (const inWorkspace of [false, true])
    test(`a page made and deleted for good in one edit is gone when that is undone${inWorkspace ? ', in a workspace' : ''} (story 959)`, async () => {
      aboutMain('1119')
      s = await operationsSite()
      const page = await s.make('document', 'Notes')
      const made = await s.make('document', 'Below', page)
      const beside = await s.make('document', 'Beside')
      await s.ok('DELETE', `/document/${page}`)
      const change = await newest()
      const says = 'Not back, as this change made it too: "Notes" and "Below".'
      const preview = await s.read<{ left: string[] }>(
        `${CHANGES}/${change}/revert${inWorkspace ? '?inWorkspace=true' : ''}`,
      )
      expect(preview.left).toContain(says)
      const done = await undone(change, inWorkspace ? { inWorkspace } : {})
      expect(done.left).toContain(says)
      if (inWorkspace) await s.publishing(done.undoWorkspace?.key as string)
      expect([await where(page), await where(made)]).toEqual([undefined, undefined])
      expect(await where(beside)).not.toBe(null)
    })

  test('one that was there before, moved below it, comes back with it (story 959)', async () => {
    s = await operationsSite()
    const old = await live('document', 'Old')
    const page = await s.make('document', 'Notes')
    await s.ok('PUT', `/document/${old}/move`, { target: { id: page } })
    await s.ok('DELETE', `/document/${page}`)
    expect(await where(old)).toBeUndefined()
    expect((await undone(await newest())).left).toEqual([])
    expect([await where(page), await where(old)]).toEqual([null, page])
  })

  test('with nothing else in it, that edit is undone and brings nothing back (story 959)', async () => {
    aboutMain('1119')
    s = await operationsSite()
    const page = await s.make('document', 'Notes')
    await s.ok('DELETE', `/document/${page}`)
    expect((await undone(await newest())).left).toEqual([
      'Not back, as this change made it too: "Notes".',
    ])
    expect(await where(page)).toBeUndefined()
  })

  test('a version a workspace made is shown and compared as its history lists it', async () => {
    s = await operationsSite()
    const page = await live('document', 'Page')
    const key = await s.opened()
    await s.change('document', page, 'Page there', key)
    const workspace = (await new WorkspaceRepository(s.db).byKey(key))?.id as number
    const version = await s.db.q
      .selectFrom('content_version')
      .select('id')
      .where('workspace_id', '=', workspace)
      .orderBy('id', 'desc')
      .limit(1)
      .executeTakeFirstOrThrow()
    const shown = await pageVersion(s.db, String(version.id), { diff: true, workspace })
    expect(shown?.name).toBe('Page there')
    expect(shown?.diff).toEqual([])
    // Main's own history and versions say nothing of it.
    expect(await pageVersion(s.db, String(version.id))).toBeUndefined()
    expect((await pageHistory(s.db, page))?.versions.map((v) => v.id)).not.toContain(
      String(version.id),
    )
  })

  test('what a publish deleted from the bin is in the bin again once it is undone', async () => {
    s = await operationsSite()
    const page = await live('document', 'Page')
    await s.ok('PUT', `/document/${page}/move-to-recycle-bin`)
    const workspace = await s.opened()
    await deletedOut(s.db, 'document', page, workspace)
    await s.publishing(workspace)
    expect(await where(page)).toBeUndefined()
    await undone(await newest())
    expect(await where(page)).toBe('bin')
  })

  test('what was in the bin before a publish is in the bin again once it is undone', async () => {
    s = await operationsSite()
    const [page, folder] = [await live('document', 'Page'), await live('document', 'Folder')]
    await s.ok('PUT', `/document/${page}/move-to-recycle-bin`)
    const workspace = await s.opened()
    await takenOut(s.db, 'document', page, folder, workspace)
    await s.ok('DELETE', `/document/${folder}`, undefined, workspace)
    await s.publishing(workspace)
    const answer = await s.send('POST', `${CHANGES}/${await newest()}/revert`, {})
    expect(answer.status, await answer.clone().text()).toBe(200)
    expect(await where(folder)).toBe(null)
    expect(await where(page)).toBe('bin')
    expect((await s.standing())[page]?.served ?? null).toBe(null)
  })
})
