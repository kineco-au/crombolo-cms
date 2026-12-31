/**
 * Story 940: what `content check` finds in a site: each kind of damage put there first, and nothing
 * said of the site before it. Then its repairs, and who is told of what. The command itself is in
 * cli-content-damage.test.ts.
 */
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Principal } from '@crombolo/api-management/domain'
import { ObjectTypes } from '@crombolo/core'
import {
  loadTreeSnapshot,
  NodeRepository,
  namedInValue,
  planRepair,
  storedDamage,
  WorkspaceFileRepository,
  writeRepair,
} from '@crombolo/data'
import {
  type ContentAsked,
  type ContentFinding,
  checkContent,
  damageOf,
  repairContent,
} from '@crombolo/server/content-commands'
import { askedOf, someone } from './support/content-site.ts'
import { damage, damageSite } from './support/damage.ts'
import { dialectUnderTest } from './support/db.ts'
import { expectUndamaged } from './support/undamaged.ts'

setDefaultTimeout(60_000)

let s: Awaited<ReturnType<typeof damageSite>>
beforeEach(async () => {
  s = await damageSite()
  await expectUndamaged(s.h)
})
afterEach(async () => {
  await s.close()
  rmSync(s.dir, { recursive: true, force: true })
})

const looked = async (): Promise<ContentFinding[]> =>
  (await damageOf(s.db, s.h.server.config)).findings
/** Kind, item and language of each, which is what the tests put there. */
const said = async () =>
  (await looked())
    .map(({ kind, item, culture }) => `${kind} ${item.name}${culture ? ` ${culture}` : ''}`)
    .sort()
const id = async (key: string) => (await s.node(key)).id

describe(`damage is found (${dialectUnderTest})`, () => {
  test('a page whose parent is gone, or is something that can’t hold it', async () => {
    await damage(s.db, `UPDATE node SET parent_id = 999999 WHERE id = ${await id(s.keys.team)}`)
    expect(await said()).toEqual(['parent-gone Team'])
    const media = await s.node(s.keys.file)
    await damage(
      s.db,
      `UPDATE node SET parent_id = ${media.id}, path = '${media.path},${await id(s.keys.team)}' WHERE id = ${await id(s.keys.team)}`,
    )
    expect(await said()).toEqual(['in-no-list Team'])
  })

  test('a place in the tree that isn’t below its parent', async () => {
    await damage(s.db, `UPDATE node SET path = '-1,7' WHERE id = ${await id(s.keys.team)}`)
    expect(await said()).toEqual(['wrong-place Team'])
    expect((await looked())[0]?.repair).toBe('place')
  })

  test('an item in the recycle bin that isn’t marked so, and the other way round', async () => {
    const no = s.db.dialect.name === 'postgres' ? 'false' : '0'
    const yes = s.db.dialect.name === 'postgres' ? 'true' : '1'
    await damage(
      s.db,
      `UPDATE node SET trashed = ${no} WHERE id = ${await id(s.keys.gone)}`,
      `UPDATE node SET trashed = ${yes} WHERE id = ${await id(s.keys.promos)}`,
      `UPDATE node SET trashed = ${yes} WHERE id = ${await id(s.keys.file)}`,
    )
    const found = await looked()
    expect(found.map(({ kind, item, repair }) => [kind, item.name, repair]).sort()).toEqual([
      ['in-no-list', 'Gone', 'recycle-bin'],
      ['in-no-list', 'Leaflet', 'recycle-bin'],
      // The Library item in it is live, so taking the mark away would show it to visitors again.
      ['in-no-list', 'Promos', null],
    ])
  })

  test('a published page and Library item with no published version, and one language of a page', async () => {
    const no = s.db.dialect.name === 'postgres' ? 'false' : '0'
    for (const key of [s.keys.team, s.keys.offer])
      await damage(
        s.db,
        `UPDATE document_version SET published = ${no} WHERE id IN (SELECT id FROM content_version WHERE node_id = ${await id(key)})`,
      )
    await damage(
      s.db,
      `UPDATE document_culture_variation SET published_event_id = 999999 WHERE node_id = ${await id(s.keys.news)} AND language_id = (SELECT id FROM language WHERE iso_code = 'de-DE')`,
    )
    expect(await said()).toEqual([
      'version-gone News de-DE',
      'version-gone Offer',
      'version-gone Team',
    ])
  })

  test('a page with no draft, one with no content, and a language live on a page that isn’t', async () => {
    const no = s.db.dialect.name === 'postgres' ? 'false' : '0'
    const about = await id(s.keys.home)
    await damage(
      s.db,
      `UPDATE content_version SET current = ${no} WHERE node_id = ${about}`,
      `DELETE FROM document WHERE node_id = ${await id(s.keys.team)}`,
      `UPDATE document SET published = ${no} WHERE node_id = ${await id(s.keys.news)}`,
    )
    expect(await said()).toEqual([
      'version-gone Home',
      'version-gone News de-DE',
      'version-gone News en-US',
      'version-gone Team',
    ])
  })

  test('text under a key its field no longer has', async () => {
    const type = await id(await s.typeKey('contentPage'))
    const columns =
      'data_type_id, content_type_id, property_type_group_id, name, sort_order, mandatory, label_on_top, variations, searchable, site_search'
    await damage(
      s.db,
      `UPDATE property_type SET alias = 'title-' || id, retired_at = '2026-01-01T00:00:00.000Z' WHERE content_type_id = ${type} AND alias = 'title'`,
      `INSERT INTO property_type (alias, unique_id, ${columns}) SELECT 'title', 'a0a0a0a0-0000-4000-8000-000000000940', ${columns} FROM property_type WHERE content_type_id = ${type} AND alias LIKE 'title-%'`,
    )
    expect(await said()).toEqual(['field-key About', 'field-key Home'])
  })

  test('a field a type has twice, once of its own and once composed', async () => {
    const [page, news] = [
      await id(await s.typeKey('contentPage')),
      await id(await s.typeKey('news')),
    ]
    await damage(
      s.db,
      `INSERT INTO content_type_composition (parent_content_type_id, child_content_type_id, sort_order) VALUES (${page}, ${news}, 0)`,
    )
    expect(await said()).toEqual(['field-key News page'])
  })

  test('a type that is deleted and used, or composed of', async () => {
    const at = "'2026-01-01T00:00:00.000Z'"
    const [note, news] = [await id(await s.typeKey('note')), await id(await s.typeKey('news'))]
    await damage(
      s.db,
      `UPDATE content_type SET retired_at = ${at} WHERE node_id IN (${note}, ${news})`,
      `INSERT INTO content_type_composition (parent_content_type_id, child_content_type_id, sort_order) VALUES (${note}, ${await id(await s.typeKey('contentPage'))}, 0)`,
    )
    expect(await said()).toEqual(['type-gone News page', 'type-gone Page'])
  })

  test('a picker, a link in rich text and a block that name what is gone', async () => {
    const gone = '11111111-2222-4333-8444-555555555555'
    await damage(
      s.db,
      `UPDATE property_value SET varchar_value = REPLACE(varchar_value, '${s.keys.about.replaceAll('-', '')}', '${gone.replaceAll('-', '')}'), text_value = REPLACE(REPLACE(REPLACE(text_value, '${s.keys.about.replaceAll('-', '')}', '${gone.replaceAll('-', '')}'), '${s.keys.team.replaceAll('-', '')}', '${gone.replaceAll('-', '')}'), '${await s.typeKey('highlight')}', '${gone}') WHERE node_id = ${await id(s.keys.home)}`,
    )
    const found = await looked()
    expect(
      found.map(({ kind, problem }) => `${kind} ${problem.match(/“(\w+)”/)?.[1]}`).sort(),
    ).toEqual(
      expect.arrayContaining(['reference-gone body', 'reference-gone related', 'type-gone blocks']),
    )
    expect(new Set(found.map(({ item }) => item.name))).toEqual(new Set(['Home']))
  })

  test('a sign-in page in the recycle bin', async () => {
    const yes = s.db.dialect.name === 'postgres' ? 'true' : '1'
    const no = s.db.dialect.name === 'postgres' ? 'false' : '0'
    const page = await id(s.keys.signIn)
    await damage(
      s.db,
      `UPDATE node SET parent_id = -20, path = '-1,-20,${page}', level = 1, trashed = ${yes} WHERE id = ${page}`,
      `UPDATE document SET published = ${no} WHERE node_id = ${page}`,
    )
    expect(await said()).toEqual(['sign-in-page-gone Members'])
  })

  test('a media item whose file isn’t in the store', async () => {
    rmSync(join(s.dir, 'media'), { recursive: true, force: true })
    expect(await said()).toEqual(['file-gone Leaflet'])
    // Without a store to ask, files are not looked at.
    expect(await storedDamage(s.db)).toEqual([])
  })

  test('a workspace’s change to something that is nowhere, and an item of a workspace that is gone', async () => {
    const work = `(SELECT id FROM workspace WHERE key = '${s.keys.work}')`
    const at = "'2026-01-01T00:00:00.000Z'"
    await damage(
      s.db,
      `INSERT INTO workspace_pending (workspace_id, node_id, kind, recorded_at) VALUES (${work}, 999999, 'trash', ${at}), (${work}, 999998, 'gone', ${at})`,
    )
    expect(await said()).toEqual(['workspace-change-gone Spring'])
    await damage(
      s.db,
      'DELETE FROM workspace_pending WHERE node_id >= 999998',
      `UPDATE node SET workspace_id = 999999 WHERE id = ${await id(s.keys.draft)}`,
    )
    expect(await said()).toContain('workspace-change-gone Draft')
  })

  test('the files of a workspace that is gone, which the next of its number clears', async () => {
    const file = (id: string) =>
      `INSERT INTO workspace_file (workspace_id, path, base_hash, hash) VALUES (${id}, 'schema/lost.type.ts', 'x', 'x')`
    await damage(s.db, file('999999'))
    expect(await said()).toEqual(['workspace-change-gone number 999999'])
    const told = async (person: Principal) => (await checkContent(askedOf(s, person))).findings
    expect(await told(someone({ sections: ['pages'] }))).toEqual([])
    await new WorkspaceFileRepository(s.db).snapshot(999999, new Map([['schema/a.ts', 'a']]))
    expect([...(await new WorkspaceFileRepository(s.db).hashes(999999)).keys()]).toEqual([
      'schema/a.ts',
    ])
  })
})

test('a test that leaves damage behind is told of it in words', async () => {
  await damage(s.db, `UPDATE node SET path = '-1,7' WHERE id = ${await id(s.keys.team)}`)
  await expect(expectUndamaged(s.h)).rejects.toThrow(
    /wrong-place: page "Team" .*Its place in the tree/,
  )
  await expectUndamaged(s.h, ({ item }) => item.key === s.keys.team)
})

describe('a value’s references', () => {
  const KEY = '11111111-2222-4333-8444-555555555555'
  const items = (editor: string, value: unknown, options = {}) => [
    ...namedInValue(editor, value, options).items,
  ]
  test('are read as each editor keeps them, in blocks too', () => {
    const udi = `umb://document/${KEY.replaceAll('-', '')}`
    expect(items('Umbraco.ContentPicker', udi)).toEqual([KEY])
    expect(items('Umbraco.MultiNodeTreePicker', `${udi},${udi}`)).toEqual([KEY])
    expect(items('Umbraco.MediaPicker3', JSON.stringify([{ key: udi, mediaKey: KEY }]))).toEqual([
      KEY,
    ])
    expect(items('Umbraco.MultiUrlPicker', [{ unique: KEY, url: `/x/${KEY}` }])).toEqual([KEY])
    expect(items('Umbraco.MemberPicker', KEY)).toEqual([KEY])
    expect(items('Umbraco.MemberPicker', KEY, { membersElsewhere: true })).toEqual([])
    expect(
      items('Umbraco.RichText', { markup: `<img data-udi="umb://media/${KEY}">`, blocks: null }),
    ).toEqual([KEY])
    const block = {
      contentTypeKey: KEY,
      values: [{ editorAlias: 'Umbraco.ContentPicker', value: udi }],
    }
    const read = namedInValue('Umbraco.BlockList', { contentData: [block] })
    expect([[...read.items], [...read.types]]).toEqual([[KEY], [KEY]])
  })
  test('are not taken from what only looks like a key', () => {
    expect(items('Umbraco.TextBox', KEY)).toEqual([])
    expect(items('Umbraco.RichText', `<p>${KEY}</p>`)).toEqual([])
    expect(items('Umbraco.BlockList', { contentData: [{ key: KEY, values: [] }] })).toEqual([])
  })
})

describe(`two items at one place (${dialectUnderTest}, story 1146)`, () => {
  const beside = async (one: string, other: string) =>
    damage(
      s.db,
      `UPDATE node SET sort_order = ${(await s.node(one)).sortOrder} WHERE id = ${await id(other)}`,
    )
  const shared = async () =>
    (await looked())
      .filter(({ kind }) => kind === 'same-place')
      .map(({ item, sharing, workspace, repair }) => ({
        of: item.name,
        sharing: sharing?.map(({ name }) => name),
        workspace: workspace?.name ?? null,
        repair,
      }))
      .sort((a, b) => a.of.localeCompare(b.of))
  const order = async (parent: string | null, type: string) => {
    const at = parent ? await id(parent) : -1
    const { items } = await new NodeRepository(s.db).children(at, type, 0, 100)
    return items.map(({ text, sortOrder }) => `${text} ${sortOrder}`)
  }

  test('pages, media and Library items are told by what holds them, and put right as they stand', async () => {
    const [one, two, three] = [
      await s.page('One', { parent: s.keys.home }),
      await s.page('Two', { parent: s.keys.home }),
      await s.page('Three', { parent: s.keys.home }),
    ]
    await beside(two, one)
    await damage(s.db, `UPDATE node SET sort_order = 7 WHERE id = ${await id(three)}`)
    const [first, second] = [await s.media('First'), await s.media('Second')]
    await beside(second, first)
    await beside(s.keys.offer, await s.element('Other', s.keys.promos))

    expect(await shared()).toEqual([
      { of: 'First', sharing: ['First', 'Second'], workspace: null, repair: 'order' },
      { of: 'Home', sharing: ['One', 'Two'], workspace: null, repair: 'order' },
      { of: 'Promos', sharing: ['Offer', 'Other'], workspace: null, repair: 'order' },
    ])
    const asked: ContentAsked = askedOf(s, undefined)
    const dry = await repairContent(asked, { repair: 'order', dryRun: true })
    expect(dry.changes.map(({ item, from, to }) => [item.name, from, to])).toContainEqual([
      'Three',
      'number 7',
      'number 2',
    ])
    expect(await order(s.keys.home, ObjectTypes.Document)).toEqual(['One 1', 'Two 1', 'Three 7'])

    // A site in memory has no backup to take, so what the repair writes is written here.
    await s.db.transaction(async (tx) => writeRepair(tx, await planRepair(tx, 'order')))
    expect(await order(s.keys.home, ObjectTypes.Document)).toEqual(['One 0', 'Two 1', 'Three 2'])
    expect(await order(null, ObjectTypes.Media)).toEqual(['Leaflet 0', 'First 1', 'Second 2'])
    expect(await order(s.keys.promos, ObjectTypes.Element)).toEqual(['Offer 0', 'Other 1'])
    await expectUndamaged(s.h)
    expect(await repairContent(asked, { repair: 'order' })).toMatchObject({
      changed: false,
      changes: [],
    })
  })

  test('two that are read far from each other', async () => {
    const between = Array.from({ length: 450 }, (_, n) => ({
      key: crypto.randomUUID(),
      text: `Folder ${n}`,
    }))
    await new NodeRepository(s.db).createAll(-1, ObjectTypes.ElementContainer, between)
    await beside(s.keys.about, await s.page('Late'))
    expect(await shared()).toMatchObject([{ of: 'About', sharing: ['About', 'Late'] }])
  })

  test('nothing is said of what a workspace made or orders beside Main’s, or of the recycle bin', async () => {
    const other = await s.page('Also gone')
    await s.send('PUT', `/document/${other}/move-to-recycle-bin`, {})
    await beside(s.keys.gone, other)
    await beside(s.keys.team, s.keys.draft)
    await s.send(
      'PUT',
      '/document/sort',
      {
        parent: null,
        sorting: [
          { id: s.keys.home, sortOrder: 0 },
          { id: s.keys.about, sortOrder: 1 },
        ],
      },
      s.keys.work,
    )
    expect(await shared()).toEqual([])
  })

  test('two a workspace gives one place are named in it, and left', async () => {
    const work = `(SELECT id FROM workspace WHERE key = '${s.keys.work}')`
    for (const key of [s.keys.home, s.keys.about])
      await damage(
        s.db,
        `INSERT INTO workspace_pending (workspace_id, node_id, kind, sort_order, recorded_at) VALUES (${work}, ${await id(key)}, 'sort', 3, '2026-01-01T00:00:00.000Z')`,
      )
    expect(await shared()).toEqual([
      { of: 'About', sharing: ['About', 'Home'], workspace: 'Spring', repair: null },
    ])
    const plan = await repairContent(askedOf(s, undefined), { repair: 'order', dryRun: true })
    expect(plan.changes).toEqual([])
  })

  test('one a workspace brings back from the bin to the place it gives another is named (story 1298)', async () => {
    const work = `(SELECT id FROM workspace WHERE key = '${s.keys.work}')`
    const back = await s.page('Back')
    expect((await s.send('PUT', `/document/${back}/move-to-recycle-bin`, {})).status).toBe(200)
    const waits = async (key: string, kind: string, into: string) =>
      damage(
        s.db,
        `INSERT INTO workspace_pending (workspace_id, node_id, kind, target_parent_id, sort_order, recorded_at) VALUES (${work}, ${await id(key)}, '${kind}', ${into}, 3, '2026-01-01T00:00:00.000Z')`,
      )
    await waits(s.keys.about, 'sort', 'NULL')
    await waits(back, 'move', '-1')
    expect((await shared()).map(({ sharing, workspace }) => [sharing?.sort(), workspace])).toEqual([
      [['About', 'Back'], 'Spring'],
    ])
  })

  test('someone who may not open all of them isn’t told', async () => {
    await beside(s.keys.about, s.keys.home)
    const told = async (person: Principal) =>
      (await checkContent(askedOf(s, person))).findings.map(({ kind }) => kind)
    expect(await told(someone())).toEqual(['same-place'])
    const start = { document: { root: false, keys: [s.keys.about] } } as never
    expect(await told(someone({ start }))).toEqual([])
  })
})

describe(`who is told, and the repairs (${dialectUnderTest})`, () => {
  const as = (person?: Principal, over: Partial<ContentAsked> = {}): ContentAsked => ({
    ...askedOf(s, person),
    ...over,
  })
  const told = async (person?: Principal) =>
    (await checkContent(as(person))).findings.map(({ item }) => item.name).sort()

  test('someone limited to a folder is told only of what they may open', async () => {
    const team = await id(s.keys.team)
    await damage(
      s.db,
      `UPDATE node SET level = 9 WHERE id IN (${team}, ${await id(s.keys.home)}, ${await id(s.keys.offer)}, ${await id(s.keys.draft)})`,
      `UPDATE content_type SET retired_at = '2026-01-01T00:00:00.000Z' WHERE node_id = ${await id(await s.typeKey('news'))}`,
      `INSERT INTO workspace_pending (workspace_id, node_id, kind, recorded_at) VALUES ((SELECT id FROM workspace WHERE key = '${s.keys.work}'), 999999, 'trash', '2026-01-01T00:00:00.000Z')`,
    )
    const all = ['Draft', 'Home', 'News page', 'Offer', 'Spring', 'Team']
    expect(await told()).toEqual(all)
    const start = { document: { root: false, keys: [s.keys.about] } } as never
    expect(await told(someone({ start }))).toEqual(['Offer', 'Team'])
    expect(await told(someone({ start, sections: ['site', 'pages'] }))).toEqual(['Team'])
    expect(await told(someone({ sections: ['library'] }))).toEqual(['Offer'])
  })

  test('a repair is an administrator’s, changes nothing unless it is asked to, and backs up first', async () => {
    await damage(s.db, `UPDATE node SET path = '-1,7' WHERE id = ${await id(s.keys.about)}`)
    await expect(repairContent(as(someone()), { repair: 'place' })).rejects.toThrow('administrator')
    const before = await loadTreeSnapshot(s.db, [ObjectTypes.Document])
    const planned = await repairContent(as(), { repair: 'place', dryRun: true })
    expect(planned).toMatchObject({ backup: null, changed: false })
    expect(planned.changes.map(({ item }) => item.name)).toEqual(['About'])
    expect(await loadTreeSnapshot(s.db, [ObjectTypes.Document])).toEqual(before)
    await expect(
      repairContent(as(), { repair: 'place', shown: [s.keys.home], backupTaken: true }),
    ).rejects.toThrow('More is damaged than was shown')
    if (dialectUnderTest === 'sqlite')
      // In memory there is nothing to back up.
      await expect(repairContent(as(), { repair: 'place' })).rejects.toThrow('No backup')
    expect(await loadTreeSnapshot(s.db, [ObjectTypes.Document])).toEqual(before)
  })
})
