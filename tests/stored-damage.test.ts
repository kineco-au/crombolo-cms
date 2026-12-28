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
import { loadTreeSnapshot, namedInValue, storedDamage } from '@crombolo/data'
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

  test('a schedule of a workspace that is gone, and one for a language the page isn’t in', async () => {
    const at = "'2030-01-01T00:00:00.000Z'"
    await damage(
      s.db,
      `INSERT INTO content_schedule (node_id, action, date, workspace_id) VALUES (${await id(s.keys.team)}, 'Release', ${at}, 999999)`,
      `INSERT INTO content_schedule (node_id, action, date, language_id) VALUES (${await id(s.keys.home)}, 'Release', ${at}, (SELECT id FROM language WHERE iso_code = 'de-DE'))`,
    )
    expect(await said()).toEqual(['schedule-gone Home de-DE', 'schedule-gone Team'])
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
