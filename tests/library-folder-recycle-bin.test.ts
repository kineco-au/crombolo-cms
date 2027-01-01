/** Story 930: a Library folder comes out of the recycle bin with what is in it. */

import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import {
  ChangeRepository,
  ContentTypeRepository,
  cromboloPlan,
  DocumentRepository,
  foldersInBinMigration,
  MIGRATION_STATE_KEY,
  migrate,
  NodeRepository,
} from '@crombolo/data'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest, FOLDERS_IN_BIN_REWIND } from './support/db.ts'
import { leftByAnEarlierRelease } from './support/earlier-release.ts'
import { V1 } from './support/harness.ts'
import { publishedAsMade } from './support/in-main.ts'
import { inVersions } from './support/in-versions.ts'
import { takenOut } from './support/out-of-the-bin.ts'
import { undo, undone } from './support/undone.ts'
import { API, closeSites, site, WORKSPACES } from './support/waiting-workspaces.ts'

setDefaultTimeout(60_000)
afterEach(closeSites)

const PROMO = `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const promo = blockType({
  name: 'Promo',
  allowInLibrary: true,
  properties: { body: { type: textstring, name: 'Body' } },
})
`
const TREE_PAGE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const branch = pageType({
  name: 'Branch',
  allowAtRoot: true,
  get allowChildren() { return [branch] },
  properties: { body: { type: textstring, name: 'Body' } },
})
`
const BIN = `${V1}/recycle-bin/element`
const FOLDER = `${V1}/element/folder`
const PAGE = 'skip=0&take=100'

interface Listed {
  id: string
  isFolder?: boolean
  hasChildren: boolean
}

async function library() {
  const s = await site({
    files: {
      'components/content-types/promo.type.ts': PROMO,
      'components/content-types/branch.type.ts': TREE_PAGE,
      'components/content-types/branch.tsx': 'export default () => <main />\n',
    },
  })
  const types = new ContentTypeRepository(s.db)
  const call = async (method: string, path: string, body?: unknown, workspace?: string) =>
    s.ok(await s.call(s.admin, method, path, body, workspace))
  const answers = async (method: string, path: string, body?: unknown, workspace?: string) =>
    (await s.call(s.admin, method, path, body, workspace)).status
  const read = async <T>(path: string, workspace?: string) =>
    (await (await call('GET', path, undefined, workspace)).json()) as T
  const madeBy = async (response: Response) =>
    (await s.ok(response, 201)).headers.get('umb-generated-resource') as string
  const folder = async (name: string, parent: string | null = null) =>
    madeBy(await s.call(s.admin, 'POST', FOLDER, { name, parent: parent && { id: parent } }))
  const make = async (kind: 'document' | 'element', name: string, parent: string | null = null) => {
    const type = kind === 'document' ? 'branch' : 'promo'
    const key = await madeBy(
      await s.call(s.admin, 'POST', `${V1}/${kind}`, {
        documentType: { id: (await types.byAlias(type))?.key },
        template: null,
        parent: parent && { id: parent },
        values: [{ alias: 'body', culture: null, segment: null, value: name }],
        variants: [{ culture: null, segment: null, name }],
      }),
    )
    await call('PUT', `${V1}/${kind}/${key}/publish`, { publishSchedules: [{ culture: null }] })
    return key
  }
  const item = (name: string, parent: string | null = null) => make('element', name, parent)
  /** What an item says of itself: whether it is in the bin, and its state. */
  const stands = async (key: string, kind = 'element') => {
    const said = await read<{ isTrashed: boolean; variants: Array<{ state: string }> }>(
      `${V1}/${kind}/${key}`,
    )
    return [said.isTrashed ? 'bin' : 'out', said.variants[0]?.state]
  }
  const listed = async (path: string) =>
    (await read<{ total: number; items: Listed[] }>(path)).items.map((i) => i.id)
  const inFolder = (key: string | null) =>
    listed(
      key
        ? `${V1}/tree/element/children?parentId=${key}&${PAGE}`
        : `${V1}/tree/element/root?${PAGE}`,
    )
  const inBin = async (key?: string) =>
    (
      await read<{ items: Listed[] }>(
        key ? `${BIN}/children?parentId=${key}&${PAGE}` : `${BIN}/root?${PAGE}`,
      )
    ).items
  const binnedKeys = async (key?: string) => (await inBin(key)).map((i) => i.id).sort()
  const binFolder = (key: string) => call('PUT', `${FOLDER}/${key}/move-to-recycle-bin`, {})
  const binItem = (key: string) => call('PUT', `${V1}/element/${key}/move-to-recycle-bin`, {})
  const restoreFolder = (key: string, body: object = {}) =>
    call('PUT', `${BIN}/folder/${key}/restore`, body)
  const opened = async (name: string) =>
    (
      (await (await s.ok(await s.call(s.admin, 'POST', WORKSPACES, { name }), 201)).json()) as {
        key: string
      }
    ).key
  const changes = async () =>
    (await read<{ items: Array<{ id: string; name: string | null }> }>(`${API}/changes`)).items
  const undo = (id: string | undefined, who = s.admin) =>
    s.call(who, 'POST', `${API}/changes/${id}/revert`, {})

  /** Shelf / Box / [Inner / Winter], Autumn; and Old, binned from Box before it. */
  const stocked = async () => {
    const shelf = await folder('Shelf')
    const box = await folder('Box', shelf)
    const inner = await folder('Inner', box)
    const winter = await item('Winter', inner)
    const autumn = await item('Autumn', box)
    const old = await item('Old', box)
    await binItem(old)
    return { shelf, box, inner, winter, autumn, old }
  }
  return {
    ...s,
    asked: s.call,
    call,
    answers,
    read,
    folder,
    make,
    item,
    stands,
    inFolder,
    inBin,
    binnedKeys,
    binFolder,
    binItem,
    restoreFolder,
    opened,
    changes,
    undo,
    stocked,
  }
}

describe(`a Library folder and the recycle bin (${dialectUnderTest}, story 930)`, () => {
  test('the bin shows it, with what is in it and where it was', async () => {
    const s = await library()
    const { shelf, box, inner, winter, autumn, old } = await s.stocked()
    await s.binFolder(box)
    expect(await s.binnedKeys()).toEqual([box, old].sort())
    const [shown] = (await s.inBin()).filter((i) => i.id === box)
    expect(shown).toMatchObject({ isFolder: true, hasChildren: true })
    expect(await s.binnedKeys(box)).toEqual([inner, autumn].sort())
    expect(await s.binnedKeys(inner)).toEqual([winter])
    expect(await s.read<unknown>(`${BIN}/folder/${box}/original-parent`)).toEqual({ id: shelf })
    // The restore dialog names both, and waits for ever for a name that isn't given.
    expect(await s.read<unknown>(`${V1}/item/element/folder?id=${box}&id=${shelf}`)).toEqual([
      { id: box, name: 'Box', flags: [] },
      { id: shelf, name: 'Shelf', flags: [] },
    ])
    const beside = await s.read<{ items: Listed[] }>(
      `${BIN}/siblings?target=${old}&before=10&after=10`,
    )
    expect(beside.items.map((i) => i.id).sort()).toEqual([box, old].sort())
  })

  for (const [how, body] of [
    ['restored', undefined],
    ['restored to a place given', 'target'],
  ] as const)
    test(`${how}: all in it is out of the bin, unpublished and in its place`, async () => {
      const s = await library()
      const { shelf, box, inner, winter, autumn, old } = await s.stocked()
      await s.binFolder(box)
      const other = await s.folder('Other')
      await s.restoreFolder(box, body === 'target' ? { target: { id: other } } : {})
      expect(await s.inFolder(body === undefined ? shelf : other)).toEqual([box])
      expect(await s.inFolder(box)).toEqual([inner, autumn])
      expect(await s.inFolder(inner)).toEqual([winter])
      for (const key of [winter, autumn]) expect(await s.stands(key)).toEqual(['out', 'Draft'])
      expect(await s.binnedKeys()).toEqual([old])
      expect(await s.stands(old)).toEqual(['bin', 'Trashed'])
      await s.call('PUT', `${V1}/element/${winter}/publish`, {
        publishSchedules: [{ culture: null }],
      })
      expect(await s.stands(winter)).toEqual(['out', 'Published'])
      expect(await s.stands(autumn)).toEqual(['out', 'Draft'])
    })

  test('with its own folder in the bin or gone it asks for a place', async () => {
    const s = await library()
    const { shelf, box, winter } = await s.stocked()
    await s.binFolder(box)
    await s.binFolder(shelf)
    expect(await s.answers('PUT', `${BIN}/folder/${box}/restore`, {})).toBe(400)
    expect(await s.answers('PUT', `${FOLDER}/${box}/move`, { target: { id: shelf } })).toBe(409)
    await s.call('DELETE', `${BIN}/folder/${shelf}`)
    expect(await s.answers('PUT', `${BIN}/folder/${box}/restore`, {})).toBe(400)
    await s.restoreFolder(box, { target: null })
    expect(await s.inFolder(null)).toEqual([box])
    expect(await s.stands(winter)).toEqual(['out', 'Draft'])
  })

  test('an item or folder in it is not restored alone, as a page below a binned page is not', async () => {
    const s = await library()
    const { shelf, box, inner, winter, autumn } = await s.stocked()
    const top = await s.make('document', 'Top')
    const below = await s.make('document', 'Below', top)
    await s.binFolder(box)
    await s.call('PUT', `${V1}/document/${top}/move-to-recycle-bin`, {})
    for (const path of [
      `${V1}/recycle-bin/document/${below}/restore`,
      `${BIN}/${autumn}/restore`,
      `${BIN}/folder/${inner}/restore`,
    ])
      expect(await s.answers('PUT', path, {})).toBe(409)
    await s.restoreFolder(box)
    expect(await s.inFolder(shelf)).toEqual([box])
    expect(await s.inFolder(box)).toEqual([inner, autumn])
    expect(await s.inFolder(inner)).toEqual([winter])
  })

  test('each address answers for its own kind, and binning twice keeps where it was', async () => {
    const s = await library()
    const { shelf, box, autumn } = await s.stocked()
    expect(await s.answers('PUT', `${BIN}/folder/${box}/restore`, {})).toBe(404)
    await s.binFolder(box)
    await s.binFolder(box)
    expect(await s.answers('PUT', `${BIN}/folder/${autumn}/restore`, {})).toBe(404)
    expect(await s.answers('PUT', `${BIN}/${box}/restore`, {})).toBe(404)
    await s.restoreFolder(box)
    expect(await s.inFolder(shelf)).toEqual([box])
    const kept = await s.db.q
      .selectFrom('audit_entry')
      .select(['action', 'entity_type'])
      .where('entity_key', '=', box)
      .where('action', '=', 'Restore')
      .execute()
    expect(kept).toEqual([{ action: 'Restore', entity_type: 'ElementFolder' }])
  })

  test('emptying the bin takes it and all in it for good', async () => {
    const s = await library()
    const { shelf, box, inner, winter, autumn, old } = await s.stocked()
    // Only what is in the bin goes by its address, as a page does.
    expect(await s.answers('DELETE', `${BIN}/${winter}`)).toBe(400)
    expect(await s.answers('DELETE', `${BIN}/folder/${box}`)).toBe(400)
    expect(await s.stands(winter)).toEqual(['out', 'Published'])
    await s.binFolder(box)
    await s.call('DELETE', BIN)
    expect(await s.inBin()).toEqual([])
    for (const key of [winter, autumn, old])
      expect(await s.answers('GET', `${V1}/element/${key}`)).toBe(404)
    for (const key of [box, inner]) expect(await s.answers('GET', `${FOLDER}/${key}`)).toBe(404)
    expect(await s.inFolder(null)).toEqual([shelf])
  })

  test('what uses an item in it is said again once it is out', async () => {
    const s = await library()
    const { box, winter } = await s.stocked()
    // Main refuses to bin a folder with something in it in use, so it is used once it is there.
    await s.binFolder(box)
    const page = await s.make('document', winter)
    const users = async () =>
      (
        await s.read<{ items: Array<{ id: string }> }>(
          `${V1}/element/${winter}/referenced-by?${PAGE}`,
        )
      ).items.map((i) => i.id)
    const below = async () =>
      (
        await s.read<{ items: Array<{ id: string }> }>(
          `${FOLDER}/${box}/referenced-descendants?${PAGE}`,
        )
      ).items.map((i) => i.id)
    await s.restoreFolder(box)
    expect([await users(), await below()]).toEqual([[page], [winter]])
  })

  test('in a workspace the bin and folders are Main’s, and its work on an item is kept', async () => {
    const s = await library()
    const { shelf, box, winter } = await s.stocked()
    const top = await s.make('document', 'Top')
    const below = await s.make('document', 'Below', top)
    const workspace = await s.opened('Season')
    const say = (kind: string, key: string, value: string) =>
      s.call(
        'PUT',
        `${V1}/${kind}/${key}`,
        {
          template: null,
          values: [{ alias: 'body', culture: null, segment: null, value }],
          variants: [{ culture: null, segment: null, name: 'Changed' }],
        },
        workspace,
      )
    await say('element', winter, 'Snow')
    await say('document', below, 'Snow')
    await s.binFolder(box)
    await s.call('PUT', `${V1}/document/${top}/move-to-recycle-bin`, {})
    for (const [path, body] of [
      [`${BIN}/folder/${box}/restore`, {}],
      [`${FOLDER}/${box}/move`, { target: null }],
    ] as const)
      expect(await s.answers('PUT', path, body, workspace)).toBeGreaterThanOrEqual(400)
    expect(await s.binnedKeys()).toContain(box)
    await s.restoreFolder(box)
    await s.call('PUT', `${V1}/recycle-bin/document/${top}/restore`, {})
    expect(await s.inFolder(shelf)).toEqual([box])
    const valueHeld = async (kind: string, key: string, where?: string) =>
      (await s.read<{ values: Array<{ value: unknown }> }>(`${V1}/${kind}/${key}`, where)).values[0]
        ?.value
    expect(await valueHeld('element', winter, workspace)).toBe('Snow')
    const { findings } = await s.read<{ findings: Array<{ id: string }> }>(
      `${WORKSPACES}/${workspace}/publish`,
    )
    await s.ok(await s.merge(s.admin, workspace, { accept: findings.map((f) => f.id) }))
    expect(await valueHeld('element', winter)).toBe('Snow')
    expect(await s.stands(winter)).toEqual(await s.stands(below, 'document'))
  })

  test('an item in it taken out in a workspace of 0.117.0 does as a page below a binned page does', async () => {
    const s = await library()
    const { shelf, box, winter } = await s.stocked()
    const [top, home] = [await s.make('document', 'Top'), await s.make('document', 'Home')]
    const below = await s.make('document', 'Below', top)
    await s.binFolder(box)
    await s.call('PUT', `${V1}/document/${top}/move-to-recycle-bin`, {})
    const taken = async (kind: 'document' | 'element', key: string, target: string) => {
      const workspace = await s.opened(`Take ${kind}`)
      await takenOut(s.db, kind, key, target, workspace)
      return [(await s.merge(s.admin, workspace)).status, await s.stands(key, kind)]
    }
    expect(await taken('element', winter, shelf)).toEqual(await taken('document', below, home))
    expect(await s.binnedKeys()).toContain(box)
  })
})

test(`the upgrade puts right a folder an earlier release moved out (${dialectUnderTest}, story 930)`, async () => {
  const s = await library()
  const { shelf, box, inner, winter, autumn, old } = await s.stocked()
  const kept = await s.folder('Kept', shelf)
  const within = await s.item('Within', kept)
  await s.binFolder(box)
  await s.binFolder(kept)
  // As an earlier release moved one out.
  const nodes = new NodeRepository(s.db)
  const idOf = async (key: string) => (await nodes.byKey(key))?.id as number
  await nodes.move(await idOf(box), await idOf(shelf))
  expect(await s.inFolder(shelf)).toEqual([])
  for (const statement of FOLDERS_IN_BIN_REWIND) await s.db.exec(statement)
  await s.db.exec('UPDATE key_value SET value = ? WHERE key = ?', [
    foldersInBinMigration.from,
    MIGRATION_STATE_KEY,
  ])
  expect((await migrate(s.db, cromboloPlan, { by: 'test' })).applied).toEqual([
    'AddFoldersInBin',
    'AddCompositionOrder',
    'KeepValuesAsTheyAre',
    'AddChangesOnly',
    'AddWorkspaceUntil',
    'AddMovedFromMain',
    'AddPublishRequests',
    'AddUnfinishedWork',
    'AddServerPlace',
    'AddPublicBlobs',
    'AddChangeJobs',
    'AddKeptPlaces',
  ])
  expect(await s.inFolder(shelf)).toEqual([box])
  expect((await s.inFolder(box)).sort()).toEqual([inner, autumn].sort())
  expect(await s.stands(winter)).toEqual(['out', 'Draft'])
  expect(await s.binnedKeys()).toEqual([kept, old].sort())
  expect(await s.stands(within)).toEqual(['bin', 'Trashed'])
  // Where it was is not known: the top level, as for a page binned before 0.3.0.
  await s.restoreFolder(kept)
  expect(await s.inFolder(null)).toEqual([kept, shelf])
})

describe(`a Library deletion made in Main can be undone (${dialectUnderTest}, story 930)`, () => {
  for (const [how, method, path] of [
    ['to the bin', 'PUT', '/move-to-recycle-bin'],
    ['for good', 'DELETE', ''],
  ] as const)
    test(`an item deleted ${how}`, async () => {
      const s = await library()
      const { inner, winter } = await s.stocked()
      const before = (await s.changes()).length
      await s.call(method, `${V1}/element/${winter}${path}`, method === 'PUT' ? {} : undefined)
      const [made, ...rest] = await s.changes()
      expect(rest).toHaveLength(before)
      const said = async (id?: string) =>
        (await s.read<{ pageChanges: object[] }>(`${API}/changes/${id}`)).pageChanges
      const page = await s.make('document', 'Winter')
      await s.call(method, `${V1}/document/${page}${path}`, method === 'PUT' ? {} : undefined)
      // As a page deleted so is said to be.
      expect(await said(made?.id)).toEqual(
        (await said((await s.changes())[0]?.id)).map((one) => ({
          ...one,
          key: winter,
          kind: 'element',
        })),
      )
      await undone(s.admin, (await s.changes())[0]?.id as string)
      await undone(s.admin, made?.id as string)
      expect(await s.stands(winter)).toEqual(await s.stands(page, 'document'))
      expect(await s.stands(winter)).toEqual(['out', 'Published'])
      expect(await s.inFolder(inner)).toEqual([winter])
    })

  for (const [how, method, path] of [
    ['to the bin', 'PUT', '/move-to-recycle-bin'],
    ['for good', 'DELETE', ''],
  ] as const)
    test(`an item live with a newer draft, deleted ${how}, is undone as a page is`, async () => {
      aboutMain('1123')
      const s = await library()
      const has = async (kind: 'document' | 'element') => {
        const key = await s.make(kind, 'Winter')
        const read = await s.read<{ values: object[] }>(`${V1}/${kind}/${key}`)
        const values = read.values.map((v) => ({ ...v, value: 'Newer' }))
        await leftByAnEarlierRelease(s.admin, (earlier) =>
          earlier.put(`${V1}/${kind}/${key}`, { ...read, template: null, values }),
        )
        // A page's save is in the person's open change, which would then be undone with the delete.
        await s.db.exec('UPDATE content_transfer_run SET closed_at = started_at')
        const held = async () => {
          const draft = await s.read<{ values: Array<{ value: string }> }>(`${V1}/${kind}/${key}`)
          const live = await new DocumentRepository(s.db, { kind }).byKeyLive(key)
          return [draft.values[0]?.value, live?.values[0]?.value, ...(await s.stands(key, kind))]
        }
        expect(await held()).toEqual(['Newer', 'Winter', 'out', 'PublishedPendingChanges'])
        await s.call(method, `${V1}/${kind}/${key}${path}`, method === 'PUT' ? {} : undefined)
        const [made] = await s.changes()
        const items = (
          await new ChangeRepository(s.db).itemsOf(made?.id as string, { pages: true })
        )
          .filter((i) => i.path === `pages/${key}`)
          .map((i) => JSON.parse(i.before as string))
        await undone(s.admin, made?.id as string)
        expect(await inVersions(s.db, key, kind)).toContain('Newer')
        return { kept: items.map((i) => i.live?.values[0]?.value), after: await held() }
      }
      const item = await has('element')
      expect(item.after).toEqual((await has('document')).after)
      expect(item.kept).toEqual(['Winter'])
      expect(item.after).toEqual(['Winter', 'Winter', 'out', 'Published'])
    })

  test('a folder comes back where it was, with what was live in it live', async () => {
    const s = await library()
    const { shelf, box, inner, winter, autumn, old } = await s.stocked()
    await s.call('PUT', `${V1}/element/${autumn}/unpublish`, { cultures: null })
    await s.binFolder(box)
    const [made] = await s.changes()
    const said = await s.read<{ items: Array<{ key: string; becomes: string }> }>(
      `${API}/changes/${made?.id}/revert`,
    )
    expect(said.items.map((i) => [i.key, i.becomes]).sort()).toEqual(
      [box, inner, winter, autumn].map((key) => [key, 'back']).sort(),
    )
    await undone(s.admin, made?.id as string)
    expect(await s.inFolder(shelf)).toEqual([box])
    expect(await s.inFolder(box)).toEqual([inner, autumn])
    expect(await s.stands(winter)).toEqual(['out', 'Published'])
    expect(await s.stands(autumn)).toEqual(['out', 'Draft'])
    expect(await s.binnedKeys()).toEqual([old])
    const [undoing] = await s.changes()
    await undone(s.admin, undoing?.id as string)
    expect(await s.inFolder(shelf)).toEqual([])
    expect(await s.stands(winter)).toEqual(['bin', 'Trashed'])
  })

  test('an empty folder, and one deleted for good since, come back too', async () => {
    const s = await library()
    const bare = await s.folder('Bare')
    await s.binFolder(bare)
    await undone(s.admin, (await s.changes())[0]?.id as string)
    expect(await s.inFolder(null)).toEqual([bare])
    const { shelf, box, inner, winter } = await s.stocked()
    await s.binFolder(box)
    const [made] = await s.changes()
    await s.call('DELETE', BIN)
    await undone(s.admin, made?.id as string)
    expect(await s.inFolder(shelf)).toEqual([box])
    expect(await s.inFolder(inner)).toEqual([winter])
    expect(await s.stands(winter)).toEqual(['out', 'Published'])
  })

  test('one deleted for good is not made again in a folder in the bin, and says so (story 937)', async () => {
    const s = await library()
    const { shelf, box } = await s.stocked()
    await s.binFolder(box)
    const [made] = await s.changes()
    await s.call('DELETE', BIN)
    await s.binFolder(shelf)
    const answer = await s.undo(made?.id)
    const { message } = (await answer.json()) as { message: string }
    expect([answer.status, message]).toEqual([
      409,
      '"Box" goes back into "Shelf", which is in the recycle bin. Take that out first.',
    ])
    expect(await s.binnedKeys(shelf)).toEqual([])
    await s.restoreFolder(shelf)
    await undone(s.admin, made?.id as string)
    expect(await s.inFolder(shelf)).toEqual([box])
  })

  test('one restored by hand since is in the way, and an editor may undo it once it is not', async () => {
    const s = await library()
    const { box, winter } = await s.stocked()
    await s.binFolder(box)
    const [made] = await s.changes()
    await s.restoreFolder(box)
    expect((await s.undo(made?.id)).status).toBe(409)
    await s.binFolder(box)
    const [again] = await s.changes()
    const { change } = await undo(s.people.editor, again?.id as string)
    expect((await s.stands(winter))[0]).toBe('bin')
    await publishedAsMade(s.people.editor, change?.key as string)
    expect((await s.stands(winter))[0]).toBe('out')
  })
})

test(`a media folder does all this already (${dialectUnderTest}, story 930)`, async () => {
  const s = await library()
  const media = async (name: string, parent: string | null) =>
    (
      await s.ok(
        await s.asked(s.admin, 'POST', `${V1}/media`, {
          mediaType: { id: 'f38bd2d7-65d0-48e6-95dc-87ce06ec2d3d' },
          parent: parent && { id: parent },
          values: [],
          variants: [{ culture: null, segment: null, name }],
        }),
        201,
      )
    ).headers.get('umb-generated-resource') as string
  const [shelf, other] = [await media('Shelf', null), await media('Other', null)]
  const box = await media('Box', shelf)
  const inner = await media('Inner', box)
  const old = await media('Old', box)
  const trashed = async (key: string) =>
    (await s.read<{ isTrashed: boolean }>(`${V1}/media/${key}`)).isTrashed
  const children = async (key: string) =>
    (
      await s.read<{ items: Listed[] }>(`${V1}/tree/media/children?parentId=${key}&${PAGE}`)
    ).items.map((i) => i.id)
  const bin = (key: string) => s.call('PUT', `${V1}/media/${key}/move-to-recycle-bin`, {})
  await bin(old)
  await bin(box)
  await s.call('PUT', `${V1}/recycle-bin/media/${box}/restore`, {})
  expect([await children(shelf), await children(box)]).toEqual([[box], [inner]])
  await bin(box)
  await s.call('PUT', `${V1}/recycle-bin/media/${box}/restore`, { target: { id: other } })
  expect([await children(other), await children(box)]).toEqual([[box], [inner]])
  expect([await trashed(inner), await trashed(old)]).toEqual([false, true])
})
