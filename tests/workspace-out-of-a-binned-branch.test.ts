/** Story 935: what a workspace took out of a binned branch on 0.117.0 or before (story 1150) can be published. */
import { describe, expect, test } from 'bun:test'
import { NodeRepository } from '@crombolo/data'
import { itemRow } from '../packages/backoffice-host/plugin/change-page-model.js'
import { binLink } from '../packages/backoffice-host/plugin/workspace-client.js'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, V1 } from './support/harness.ts'
import { takenOut } from './support/out-of-the-bin.ts'
import { closeSites, WORKSPACES, workspaceSite } from './support/workspace-site.ts'

closeSites()

const KINDS = ['document', 'media', 'element'] as const
type Kind = (typeof KINDS)[number]
const CHANGES = `${BACKOFFICE}/crombolo/api/changes`

/** Top / Season / Winter / Frost, with Top in the bin, and Home. A Library item holds nothing below. */
async function binned(kind: Kind) {
  const s = await workspaceSite()
  const library = kind === 'element'
  const at = library ? 'element/folder' : kind
  const ok = async (method: string, path: string, body?: unknown, workspace?: string) => {
    const answer = await s.send(s.h, method, path, body, workspace)
    expect(answer.status, `${method} ${path}: ${await answer.clone().text()}`).toBeLessThan(300)
    return answer
  }
  const top = await s.folder(kind, 'Top')
  const season = library
    ? ((
        await ok('POST', `${V1}/element/folder`, { name: 'Season', parent: { id: top } })
      ).headers.get('umb-generated-resource') as string)
    : await s.make(kind, 'Season', top)
  const winter = await s.make(kind, 'Winter', season)
  const frost = library ? null : await s.make(kind, 'Frost', winter)
  const home = await s.folder(kind, 'Home')
  const own = await s.workspace('Own')
  const nodes = new NodeRepository(s.h.server.db)
  /** The name of what it is in, `bin` for the bin itself, and whether it is in the bin. */
  const stands = async (key: string | null) => {
    const node = key ? await nodes.byKey(key) : undefined
    if (!node) return null
    const parent = node.parentId > 0 ? (await nodes.byId(node.parentId))?.text : null
    return [parent ?? (node.parentId < -1 ? 'bin' : 'top'), node.trashed ? 'binned' : 'out']
  }
  const publish = async (accept: string[] = []) => {
    const answer = await s.send(s.h, 'POST', `${WORKSPACES}/${own}/publish`, { accept })
    const said = (await answer.json()) as { blockers?: string[] }
    return { status: answer.status, blockers: said.blockers ?? [] }
  }
  const bin = () => ok('PUT', `${V1}/${at}/${top}/move-to-recycle-bin`, {})
  const out = () => takenOut(s.h.server.db, kind, winter, home, own)
  const undoLast = async () => {
    const { items } = (await (await ok('GET', CHANGES)).json()) as { items: Array<{ id: string }> }
    return s.send(s.h, 'POST', `${CHANGES}/${items[0]?.id}/revert`, {})
  }
  return {
    ...s,
    at,
    ok,
    top,
    season,
    winter,
    frost,
    home,
    own,
    stands,
    publish,
    bin,
    out,
    undoLast,
  }
}

for (const kind of KINDS)
  describe(`${kind} out of a binned branch, in a workspace (${dialectUnderTest}, story 935)`, () => {
    test('from two levels down: publishes with what is below it, and can be undone', async () => {
      const s = await binned(kind)
      await s.bin()
      await s.out()
      expect(await s.stands(s.winter)).toEqual(['Season', 'binned'])

      expect(await s.publish()).toEqual({ status: 200, blockers: [] })
      expect(await s.stands(s.winter)).toEqual(['Home', 'out'])
      if (s.frost) expect(await s.stands(s.frost)).toEqual(['Winter', 'out'])
      expect(await s.stands(s.top)).toEqual(['bin', 'binned'])
      expect(await s.stands(s.season)).toEqual(['Top', 'binned'])

      const undone = await s.undoLast()
      expect(undone.status, await undone.clone().text()).toBe(200)
      expect(await s.stands(s.winter)).toEqual(['bin', 'binned'])
      if (s.frost) expect(await s.stands(s.frost)).toEqual(['Winter', 'binned'])
    })

    test('changed there too: the change is published with it', async () => {
      const s = await binned(kind)
      await s.bin()
      await s.out()
      const values =
        kind === 'media' ? [] : [{ alias: 'body', culture: null, segment: null, value: 'Snow' }]
      const changed = { ...s.body(kind, 'Snow', null), values }
      await s.ok('PUT', `${V1}/${kind}/${s.winter}`, changed, s.own)
      expect(await s.publish()).toEqual({ status: 200, blockers: [] })
      expect(await s.stands(s.winter)).toEqual(['Home', 'out'])
      expect(await s.nameOf(kind, s.winter)).toBe('Snow')
    })

    test('the branch restored in Main meanwhile: refused by name, and nothing moves', async () => {
      const s = await binned(kind)
      await s.bin()
      await s.out()
      await s.ok('PUT', `${V1}/recycle-bin/${s.at}/${s.top}/restore`, { target: null })
      expect(await s.publish()).toEqual({
        status: 409,
        blockers: ['"Winter" was moved in Main since.'],
      })
      expect(await s.stands(s.winter)).toEqual(['Season', 'out'])
      // Moved again where it now is, it publishes.
      await s.out()
      expect(await s.publish()).toEqual({ status: 200, blockers: [] })
      expect(await s.stands(s.winter)).toEqual(['Home', 'out'])
    })

    test('the bin emptied in Main meanwhile: asked about by name', async () => {
      const s = await binned(kind)
      await s.bin()
      await s.out()
      await s.ok('DELETE', `${V1}/recycle-bin/${kind}`)
      const [asked] = (await s.publish()).blockers
      expect(asked).toStartWith(
        `"Winter" was deleted in Main; the workspace's changes to it are not published.`,
      )
      expect(await s.publish(['gone'])).toEqual({ status: 200, blockers: [] })
      expect(await s.stands(s.winter)).toBeNull()
    })

    test('moved there before Main binned the branch: still refused by name', async () => {
      const s = await binned(kind)
      await s.out()
      await s.bin()
      expect(await s.publish()).toEqual({
        status: 409,
        blockers: ['"Winter" is in the recycle bin in Main.'],
      })
      expect(await s.stands(s.winter)).toEqual(['Season', 'binned'])
    })

    test('what is beside a binned item is kept to who may open the bin', async () => {
      const s = await binned(kind)
      await s.bin()
      const beside = async (who = s.h) => {
        const path = `${V1}/recycle-bin/${kind}/siblings?target=${s.top}&before=10&after=10`
        const answer = await s.send(who, 'GET', path)
        expect(answer.status).toBe(200)
        return (await answer.json()) as { totalBefore: number; totalAfter: number; items: object[] }
      }
      expect((await beside()).items).toHaveLength(1)
      const held = await s.person('held', [], s.startingAt(kind, s.home))
      expect(await beside(held)).toEqual({ totalBefore: 0, totalAfter: 0, items: [] })
    })
  })

test(`a page restored by hand with one below it can be undone, until another is added (${dialectUnderTest}, story 935)`, async () => {
  const s = await binned('document')
  await s.bin()
  await s.ok('PUT', `${V1}/recycle-bin/document/${s.top}/restore`, { target: null })
  await s.h.server.db.exec('UPDATE content_transfer_run SET closed_at = started_at')
  const added = await s.make('document', 'Added', s.winter)
  await s.h.server.db.exec('UPDATE content_transfer_run SET closed_at = started_at')
  const { items } = (await (await s.ok('GET', CHANGES)).json()) as { items: Array<{ id: string }> }
  const undo = () => s.send(s.h, 'POST', `${CHANGES}/${items[1]?.id}/revert`, {})
  expect((await undo()).status).toBe(409)
  await s.ok('DELETE', `${V1}/document/${added}`)
  const undone = await undo()
  expect(undone.status, await undone.clone().text()).toBe(200)
  expect(await s.stands(s.top)).toEqual(['bin', 'binned'])
  expect(await s.stands(s.frost)).toEqual(['Winter', 'binned'])
})

describe(`a deleted item in a publish’s summary (${dialectUnderTest}, story 935)`, () => {
  for (const [kind, bin] of [
    ['document', 'section/content/workspace/document-recycle-bin-root'],
    ['media', 'section/content/media/workspace/media-recycle-bin-root'],
    ['element', 'section/content/library/workspace/element-recycle-bin-root'],
  ] as const)
    test(`${kind}: links to its own bin, until it is deleted from there`, async () => {
      const s = await workspaceSite()
      const key = await s.make(kind, 'Winter', null)
      const home = await s.folder(kind, 'Home')
      const own = await s.workspace('Own')
      const send = async (method: string, path: string, body?: unknown, workspace?: string) => {
        const answer = await s.send(s.h, method, path, body, workspace)
        expect(answer.status, `${path}: ${await answer.clone().text()}`).toBeLessThan(300)
        return answer
      }
      await send('PUT', `${V1}/${kind}/${key}/move-to-recycle-bin`, {}, own)
      const published = await send('POST', `${WORKSPACES}/${own}/publish`, {
        accept: ['page-deleted'],
      })
      const { changeId } = (await published.json()) as { changeId: string }

      const held = await s.person('held', [], s.startingAt(kind, home))
      const links = async () => {
        const change = await (await send('GET', `${CHANGES}/${changeId}?undo=true`)).json()
        expect(change.pageChanges).toMatchObject([{ key, did: 'deleted' }])
        const people = [s.h, held].map((who) => who.json<object>(`${V1}/user/current`))
        return (await Promise.all(people)).map(
          (user) => itemRow(change.pageChanges[0], { user }).link?.path,
        )
      }
      expect(await links()).toEqual([bin, undefined])
      await send('DELETE', `${V1}/recycle-bin/${kind}/${key}`)
      expect(await links()).toEqual([undefined, undefined])
    })
})

describe('the recycle bin a publish’s summary links each deleted item to (story 935)', () => {
  const everything = {
    allowedSections: ['Crombolo.Section.Pages', 'Umb.Section.Media', 'Umb.Section.Library'],
    hasDocumentRootAccess: true,
    hasMediaRootAccess: true,
    hasElementRootAccess: true,
  }
  const row = (of?: string) => ({ key: 'a', name: 'A', inBin: true, ...(of ? { of } : {}) })

  test('each kind has its own', () => {
    expect([undefined, 'media', 'element'].map((of) => binLink(row(of), everything))).toEqual([
      'section/content/workspace/document-recycle-bin-root',
      'section/content/media/workspace/media-recycle-bin-root',
      'section/content/library/workspace/element-recycle-bin-root',
    ])
  })

  test('none for what has no bin or is not in it, nor for who may not open it', () => {
    expect(binLink(row('blueprint'), everything)).toBeUndefined()
    expect(binLink({ ...row(), inBin: false }, everything)).toBeUndefined()
    expect(binLink(row(), undefined)).toBeUndefined()
    expect(binLink(row('media'), { ...everything, hasMediaRootAccess: false })).toBeUndefined()
    const pagesAlone = { ...everything, allowedSections: ['Crombolo.Section.Pages'] }
    expect(binLink(row('element'), pagesAlone)).toBeUndefined()
    expect(binLink(row(), pagesAlone)).toBeDefined()
  })
})
