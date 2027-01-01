/** Story 919: what comes out of the recycle bin is a draft in every language. */

import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { ObjectTypes } from '@crombolo/core'
import {
  ContentTypeRepository,
  cromboloPlan,
  DocumentRepository,
  FolderRepository,
  LanguageRepository,
  MIGRATION_STATE_KEY,
  migrate,
  restoredAsDraftsMigration,
} from '@crombolo/data'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest, RESTORED_AS_DRAFTS_REWIND } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { type MediaLanguageSite, mediaLanguageSite } from './support/media-languages.ts'
import { takenOut } from './support/out-of-the-bin.ts'
import { undone } from './support/undone.ts'
import { API, closeSites, site, WORKSPACES } from './support/waiting-workspaces.ts'

setDefaultTimeout(60_000)
const media: MediaLanguageSite[] = []
afterEach(async () => {
  await closeSites()
  while (media.length > 0) await media.pop()?.close()
})

const [EN, NL, FR] = ['en-US', 'nl-NL', 'fr-FR'] as const
type Kind = 'document' | 'element'

const definition = (maker: string, alias: string, more: string) =>
  `import { ${maker}, textstring } from '@crombolo/crombolo/schema'

export const ${alias} = ${maker}({
  name: '${alias}',
  variesByCulture: true,
  ${more}
  properties: { title: { type: textstring, name: 'Title', variesByCulture: true } },
})
`

async function languages(kind: Kind) {
  const s = await site({
    files: {
      'components/content-types/landing.type.ts': definition(
        'pageType',
        'landing',
        'allowAtRoot: true, get allowChildren() { return [landing] },',
      ),
      'components/content-types/landing.tsx': 'export default () => <main />\n',
      'components/content-types/promo.type.ts': definition(
        'blockType',
        'promo',
        'allowInLibrary: true,',
      ),
    },
  })
  const repo = new LanguageRepository(s.db)
  for (const [isoCode, cultureName, isDefault] of [
    [EN, 'English', true],
    [NL, 'Dutch', false],
    [FR, 'French', false],
  ] as const)
    await repo.save({ isoCode, cultureName, isDefault, isMandatory: false, fallbackIsoCode: null })
  const type = await new ContentTypeRepository(s.db).byAlias(
    kind === 'document' ? 'landing' : 'promo',
  )
  const at = `${V1}/${kind}`
  const call = async (method: string, path: string, body?: unknown, workspace?: string) =>
    s.ok(await s.call(s.admin, method, path, body, workspace))
  const publish = (key: string, cultures: readonly string[]) =>
    call('PUT', `${at}/${key}/publish`, {
      publishSchedules: cultures.map((culture) => ({ culture })),
    })
  /** One in three languages, live in English and Dutch. */
  const make = async (name: string, parent: string | null = null) => {
    const cultures = [EN, NL, FR]
    const made = await s.ok(
      await s.call(s.admin, 'POST', at, {
        documentType: { id: type?.key },
        template: null,
        parent: parent ? { id: parent } : null,
        values: cultures.map((culture) => ({
          alias: 'title',
          culture,
          segment: null,
          value: name,
        })),
        variants: cultures.map((culture) => ({ culture, segment: null, name })),
      }),
      201,
    )
    const key = made.headers.get('umb-generated-resource') as string
    await publish(key, [EN, NL])
    return key
  }
  /** What is said of it, language by language. */
  const states = async (key: string, workspace?: string) =>
    Object.fromEntries(
      (
        (await (await call('GET', `${at}/${key}`, undefined, workspace)).json()) as {
          variants: Array<{ culture: string; state: string }>
        }
      ).variants.map((v) => [v.culture, v.state]),
    )
  /** The languages visitors are served. */
  const live = async (key: string) =>
    ((await new DocumentRepository(s.db).ofKind(kind).eventMarkers(key))?.served ?? [])
      .flatMap((one) => (one.eventId !== null ? [one.culture] : []))
      .sort()
  const bin = (key: string, workspace?: string) =>
    call('PUT', `${at}/${key}/move-to-recycle-bin`, {}, workspace)
  const restore = (key: string) =>
    call('PUT', `${V1}/recycle-bin/${kind}/${key}/restore`, { target: null })
  const folder = async (name: string) =>
    (
      await s.ok(await s.call(s.admin, 'POST', `${V1}/element/folder`, { name, parent: null }), 201)
    ).headers.get('umb-generated-resource') as string
  const opened = async (name: string) =>
    (
      (await (await s.ok(await s.call(s.admin, 'POST', WORKSPACES, { name }), 201)).json()) as {
        key: string
      }
    ).key
  const go = async (workspace: string, accept: string[] = []) =>
    (
      (await (await s.ok(await s.merge(s.admin, workspace, { accept }))).json()) as {
        changeId: string
      }
    ).changeId
  const binnedByWorkspace = async (key: string) => {
    const workspace = await opened('Tidy')
    await bin(key, workspace)
    return go(workspace, ['page-deleted'])
  }
  const undo = (change: string) => undone(s.admin, change)
  return {
    ...s,
    at,
    folder,
    call,
    publish,
    make,
    states,
    live,
    bin,
    restore,
    opened,
    go,
    binnedByWorkspace,
    undo,
  }
}

const DRAFT = { [EN]: 'Draft', [NL]: 'Draft', [FR]: 'Draft' }

for (const kind of ['document', 'element'] as const)
  describe(`out of the recycle bin (${kind}, ${dialectUnderTest}, story 919)`, () => {
    for (const [how, workspace] of [
      ['binned in Main', false],
      ['binned by a workspace', true],
    ] as const) {
      const restored = async () => {
        const s = await languages(kind)
        const key = await s.make('Offers')
        expect(await s.live(key)).toEqual([EN, NL])
        await (workspace ? s.binnedByWorkspace(key) : s.bin(key))
        await s.restore(key)
        expect(await s.live(key)).toEqual([])
        return { s, key }
      }
      test(`${how} and restored: a draft in every language`, async () => {
        aboutMain('1123')
        const { s, key } = await restored()
        expect(await s.states(key)).toEqual(DRAFT)
      })

      test(`${how} and restored: one language published goes live alone`, async () => {
        aboutMain('1123')
        const { s, key } = await restored()
        await s.publish(key, [EN])
        expect(await s.live(key)).toEqual([EN])
        expect((await s.states(key))[NL]).toBe('Draft')
      })
    }

    test('moved out of it, as an import does: the same', async () => {
      const s = await languages(kind)
      const key = await s.make('Offers')
      await s.bin(key)
      await takenOut(s.db, kind, key, null)
      expect(await s.states(key)).toEqual(DRAFT)
      await s.publish(key, [NL])
      expect(await s.live(key)).toEqual([NL])
    })

    test('undoing the publish that deleted it puts back the languages that were live', async () => {
      aboutMain('1123')
      const s = await languages(kind)
      const key = await s.make('Offers')
      const change = await s.binnedByWorkspace(key)
      expect(await s.live(key)).toEqual([])
      await s.undo(change)
      expect(await s.live(key)).toEqual([EN, NL])
      expect(await s.states(key)).toEqual({ [EN]: 'Published', [NL]: 'Published', [FR]: 'Draft' })
    })

    test('taken out in a workspace of 0.117.0 and published: the same', async () => {
      const s = await languages(kind)
      const key = await s.make('Offers')
      await s.bin(key)
      const workspace = await s.opened('Back')
      await takenOut(s.db, kind, key, null, workspace)
      await s.go(workspace)
      expect(await s.states(key)).toEqual(DRAFT)
      await s.publish(key, [EN])
      expect(await s.live(key)).toEqual([EN])
    })

    test('the upgrade puts right what an earlier release restored, and leaves what is live', async () => {
      aboutMain('1123')
      const s = await languages(kind)
      const [restored, binned, untouched, down] = [
        await s.make('Restored'),
        await s.make('Binned'),
        await s.make('Untouched'),
        await s.make('Down'),
      ]
      await s.bin(restored)
      await s.restore(restored)
      await s.bin(binned)
      await s.call('PUT', `${s.at}/${down}/unpublish`, { cultures: [NL] })
      const yes = s.db.dialect.boolValue(true) as boolean
      // As an earlier release left the two.
      await s.db.q
        .updateTable('document_culture_variation')
        .set({ published: yes, edited: s.db.dialect.boolValue(false) as boolean })
        .where('language_id', 'in', (eb) =>
          eb.selectFrom('language').select('id').where('iso_code', 'in', [EN, NL]),
        )
        .where('node_id', 'in', (eb) =>
          eb.selectFrom('node').select('id').where('unique_id', 'in', [restored, binned]),
        )
        .execute()
      expect((await s.states(restored))[EN]).toBe('Published')
      // A workspace that began on it since took its marks.
      const workspace = await s.opened('Since')
      const read = (await (await s.call('GET', `${s.at}/${restored}`)).json()) as object
      await s.call('PUT', `${s.at}/${restored}`, { ...read, template: null }, workspace)
      expect((await s.states(restored, workspace))[NL]).toMatch(/^Published/)

      for (const statement of RESTORED_AS_DRAFTS_REWIND) await s.db.exec(statement)
      await s.db.exec('UPDATE key_value SET value = ? WHERE key = ?', [
        restoredAsDraftsMigration.from,
        MIGRATION_STATE_KEY,
      ])
      expect((await migrate(s.db, cromboloPlan, { by: 'test' })).applied).toEqual([
        'RestoredAsDrafts',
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
      expect(await s.states(restored)).toEqual(DRAFT)
      expect(await s.states(restored, workspace)).toEqual(DRAFT)
      expect(await s.live(untouched)).toEqual([EN, NL])
      expect(await s.live(down)).toEqual([EN])
      await s.publish(restored, [EN])
      expect(await s.live(restored)).toEqual([EN])
      await s.restore(binned)
      expect(await s.states(binned)).toEqual(DRAFT)
    })
  })

describe(`out of the recycle bin with what is above it (${dialectUnderTest}, story 919)`, () => {
  test('a page below comes back a draft in every language too', async () => {
    const s = await languages('document')
    const parent = await s.make('Offers')
    const child = await s.make('Winter', parent)
    await s.bin(parent)
    await s.restore(parent)
    expect(await s.states(child)).toEqual(DRAFT)
    await s.publish(parent, [EN])
    await s.publish(child, [EN])
    expect(await s.live(child)).toEqual([EN])
  })

  test('undoing a delete made in Main puts back the languages that were live', async () => {
    aboutMain('1123')
    const s = await languages('document')
    const key = await s.make('Offers')
    await s.bin(key)
    const [made] = (
      (await (await s.call('GET', `${API}/changes`)).json()) as { items: Array<{ id: string }> }
    ).items
    expect(made?.id, 'the delete is a change').toBeDefined()
    await s.undo(made?.id as string)
    expect(await s.live(key)).toEqual([EN, NL])
  })

  test('a Library item comes back with its folder a draft in every language', async () => {
    const s = await languages('element')
    const folder = await s.folder('Box')
    const key = await s.make('Winter', folder)
    expect(
      (await s.admin.put(`${V1}/element/folder/${folder}/move-to-recycle-bin`, {})).status,
    ).toBe(200)
    // As the revert of an import takes one out.
    await new FolderRepository(s.db, ObjectTypes.ElementContainer, ObjectTypes.Element).restore(
      folder,
      null,
    )
    expect(await s.states(key)).toEqual(DRAFT)
    await s.publish(key, [EN])
    expect(await s.live(key)).toEqual([EN])
  })

  test('a media item comes back in every language it had', async () => {
    const s = await mediaLanguageSite({ type: { varies: true } })
    media.push(s)
    const [de, en] = ['de-DE', EN]
    const key = await s.create({ [en]: 'Hours', [de]: 'Zeiten' }, [
      await s.file(en, 'en.png'),
      await s.file(de, 'de.png'),
    ])
    const before = await s.held(key)
    const variants = async () =>
      (
        (await (await s.h.call(`${V1}/media/${key}`)).json()) as {
          variants: Array<Record<string, unknown>>
        }
      ).variants.map(({ culture, state }) => [culture, state])
    const said = await variants()
    await s.done(await s.h.put(`${V1}/media/${key}/move-to-recycle-bin`, {}))
    await s.done(await s.h.put(`${V1}/recycle-bin/media/${key}/restore`, { target: null }))
    expect(await s.held(key)).toEqual(before)
    expect(await variants()).toEqual(said)
    expect(await s.served(await s.src(key, de))).toBe(200)
  })
})
