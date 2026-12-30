/**
 * Story 839: a language is deleted with all it holds, once an administrator has been told what
 * goes; every other language is left exactly as it was.
 */

import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import {
  type Db,
  dictionaryWithout,
  LanguageRepository,
  type LanguageUse,
  languageHeldWords,
  RedirectRepository,
  UserGroupRepository,
  withoutBlockLanguage,
} from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, signInAsGroup, V1 } from './support/harness.ts'
import {
  DE,
  EN,
  FR,
  type MediaLanguageSite,
  mediaLanguageSite,
  picture,
  WORKSPACES,
} from './support/media-languages.ts'
import { closeSites, site as waiting } from './support/waiting-workspaces.ts'

setDefaultTimeout(60_000)

const LANGUAGES = `${BACKOFFICE}/crombolo/api/languages`

interface View {
  inUse: boolean
  use: LanguageUse
  seen: string
  heldBy: Array<{ name: string; state: string }>
}

let open: MediaLanguageSite[] = []
afterEach(async () => {
  for (const s of open) await s.close()
  open = []
})
const site = async (
  options: Parameters<typeof mediaLanguageSite>[0] = { type: { varies: true } },
) => {
  const s = await mediaLanguageSite(options)
  open.push(s)
  return s
}

const look = async (s: MediaLanguageSite, iso: string) =>
  (await (await s.done(await s.h.call(`${LANGUAGES}/${iso}/deletion`))).json()) as View
const remove = (s: MediaLanguageSite, iso: string, seen?: string, as: Harness = s.h) =>
  as.del(`${LANGUAGES}/${iso}${seen === undefined ? '' : `?seen=${seen}`}`)
const deleted = async (s: MediaLanguageSite, iso: string) =>
  s.done(await remove(s, iso, (await look(s, iso)).seen))

/** Tables that record that something happened, or are worked out again from the others. */
const RECORDS =
  /^(audit|change|cache_instruction|content_checkpoint|content_event|content_transfer|file_|key_value|schema_state|search_|server_|site_file|site_search|sqlite_)/

/** Every row of every table by what it is, but for those naming the language. */
async function others(db: Db, languageId: number) {
  const tables = (await db.q.introspection.getTables()).filter((t) => !RECORDS.test(t.name))
  const out: Record<string, string[]> = {}
  for (const table of tables) {
    const rows = (await db.q
      .selectFrom(table.name as 'node')
      .selectAll()
      .execute()) as unknown as Array<Record<string, unknown>>
    out[table.name] = rows
      .filter((row) => Number(row.language_id ?? -1) !== languageId)
      .filter((row) => table.name !== 'language' || Number(row.id) !== languageId)
      .map((row) => JSON.stringify(row))
      .sort()
  }
  return out
}
const idOf = async (s: MediaLanguageSite, iso: string) =>
  Number(
    (
      await s.db.q
        .selectFrom('language')
        .select('id')
        .where('iso_code', '=', iso)
        .executeTakeFirst()
    )?.id ?? 0,
  )

const word = async (s: MediaLanguageSite, name: string, texts: Record<string, string>) =>
  s.done(
    await s.h.post(`${V1}/dictionary`, {
      name,
      parent: null,
      translations: Object.entries(texts).map(([isoCode, translation]) => ({
        isoCode,
        translation,
      })),
    }),
    201,
  )

/** A page live in these languages alone, which English must not be required for. */
async function pageIn(s: MediaLanguageSite, names: Record<string, string>, parent?: string) {
  await s.done(
    await s.h.put(`${V1}/language/${EN}`, {
      name: 'English (United States)',
      isDefault: true,
      isMandatory: false,
      fallbackIsoCode: null,
    }),
  )
  const made = await s.done(
    await s.h.post(`${V1}/document`, {
      documentType: { id: await s.typeKey('home') },
      parent: parent ? { id: parent } : null,
      template: null,
      values: [],
      variants: Object.entries(names).map(([culture, name]) => ({ culture, segment: null, name })),
    }),
    201,
  )
  const key = made.headers.get('umb-generated-resource') as string
  await s.done(
    await s.h.put(`${V1}/document/${key}/publish`, {
      publishSchedules: Object.keys(names).map((culture) => ({ culture })),
    }),
  )
  return key
}

describe('the pure parts', () => {
  test('one language’s words leave a dictionary file, every other line as it was', () => {
    const both = JSON.stringify({
      key: 'a',
      name: 'Hi',
      translations: [
        { isoCode: 'en-US', translation: 'Hi' },
        { isoCode: 'fr-FR', translation: 'Salut' },
      ],
    })
    const one = '{"key":"b", "translations":[{"isoCode":"en-US","translation":"Bye"}]}'
    expect(dictionaryWithout(`${both}\n${one}\n`, 'FR-fr')).toBe(
      `${JSON.stringify({ key: 'a', name: 'Hi', translations: [{ isoCode: 'en-US', translation: 'Hi' }] })}\n${one}\n`,
    )
  })

  test('one language’s text leaves a block, and the others’ stays', () => {
    const value = (cultures: string[]) => ({
      contentData: [
        {
          key: 'k',
          contentTypeKey: 't',
          values: cultures.map((culture) => ({
            alias: 'a',
            culture,
            segment: null,
            value: culture,
          })),
        },
      ],
      settingsData: [],
      expose: cultures.map((culture) => ({ contentKey: 'k', culture, segment: null })),
    })
    const left = withoutBlockLanguage(JSON.stringify(value([EN, FR])), FR)
    expect(JSON.parse(String(left)).contentData).toEqual(value([EN]).contentData)
  })

  test('the workspaces holding it are named only where they are given', () => {
    expect(languageHeldWords('German', [{ key: 'k', name: 'Spring', state: 'waiting' }])).toBe(
      'German can’t be deleted yet: the workspace "Spring" has changes in it.',
    )
    expect(languageHeldWords('German')).not.toContain('"')
  })
})

describe(`a language deleted with what it holds (${dialectUnderTest})`, () => {
  test('all of it goes, and every other language’s rows are as they were', async () => {
    const s = await site()
    const item = await s.create({ [EN]: 'Hours', [DE]: 'Zeiten', [FR]: 'Horaires' }, [
      await s.file(EN, 'en.png', { body: picture(10, 10) }),
      await s.file(DE, 'de.png', { body: picture(11, 11) }),
      await s.file(FR, 'fr.png', { body: picture(12, 12) }),
    ])
    const [en, de, fr] = [await s.src(item, EN), await s.src(item, DE), await s.src(item, FR)]
    const page = await s.page(await s.everywhere([item]))
    const only = await pageIn(s, { [FR]: 'Seulement' })
    const binned = await pageIn(s, { [EN]: 'Old', [FR]: 'Vieux' })
    await s.done(await s.h.put(`${V1}/document/${binned}/move-to-recycle-bin`, {}))
    await word(s, 'Greeting', { [EN]: 'Hello', [DE]: 'Hallo', [FR]: 'Bonjour' })
    const groups = new UserGroupRepository(s.db)
    const [editor, writer] = [await groups.byAlias('editor'), await groups.byAlias('writer')]
    if (!editor || !writer) throw new Error('no groups')
    await groups.save({ ...editor, hasAccessToAllLanguages: false, languages: [FR] })
    await groups.save({ ...writer, hasAccessToAllLanguages: false, languages: [DE, FR] })

    const { use, seen, inUse, heldBy } = await look(s, FR)
    expect({ inUse, heldBy }).toEqual({ inUse: true, heldBy: [] })
    expect(use).toEqual({
      pages: 3,
      pagesLive: 2,
      libraryItems: 0,
      libraryItemsLive: 0,
      media: 1,
      files: 1,
      words: 1,
      hostNames: 1,
      schedules: 0,
      groups: [editor.name, writer.name].sort(),
      takenDown: ['Seulement'],
      leftWithout: [editor.name],
    })

    const id = await idOf(s, FR)
    const before = await others(s.db, id)
    const [enShown, deShown] = [await s.shown(EN), await s.shown(DE)]
    await s.done(await remove(s, FR, seen))
    const after = await others(s.db, id)

    const changed = Object.keys(before).filter(
      (table) => JSON.stringify(before[table]) !== JSON.stringify(after[table]),
    )
    // The page live in it alone is taken down, and its file's own record goes. `server` is its own check-in.
    expect(
      changed.filter(
        (t) => !['document', 'document_version', 'media_file', 'node_file', 'server'].includes(t),
      ),
    ).toEqual([])
    const onlyId = await s.db.q
      .selectFrom('node')
      .select('id')
      .where('unique_id', '=', only.toLowerCase())
      .executeTakeFirst()
    const touched = (after.document ?? []).filter((row) => !before.document?.includes(row))
    expect(touched.map((row) => Number(JSON.parse(row).node_id))).toEqual([Number(onlyId?.id)])
    expect(await new LanguageRepository(s.db).byIso(FR)).toBeUndefined()
    for (const table of await s.db.q.introspection.getTables())
      if (table.columns.some((c) => c.name === 'language_id'))
        expect(
          await s.db.q
            .selectFrom(table.name as 'domain')
            .selectAll()
            .where('language_id', '=', id)
            .execute(),
          table.name,
        ).toEqual([])
    expect([s.stored(en), s.stored(de), s.stored(fr)]).toEqual([true, true, false])
    expect(await s.shown(EN)).toEqual(enShown)
    expect(await s.shown(DE)).toEqual(deShown)
    expect((await s.held(item)).names).toEqual({ [EN]: 'Hours', [DE]: 'Zeiten' })
    // Opened with nothing in it live, rather than lost.
    const left = await s.h.json<{ variants: Array<{ state: string }> }>(`${V1}/document/${only}`)
    expect(left.variants.every((v) => !/^Published/.test(v.state))).toBe(true)
    expect((await s.h.call(`${V1}/document/${page}`)).status).toBe(200)
  })

  test('search, the sitemap and the Delivery API follow at once', async () => {
    const s = await site({
      type: { varies: true },
      files: {
        'components/content-types/home.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const home = pageType({
  name: 'Home',
  allowAtRoot: true,
  variesByCulture: true,
  get allowChildren() {
    return [home]
  },
})
`,
      },
    })
    const home = await s.page({})
    const only = await pageIn(s, { [FR]: 'Seulement' }, home)
    await new RedirectRepository(s.db).save({
      source: 'tracked',
      matchKind: 'exact',
      pattern: '/ancien',
      rootKey: null,
      culture: FR,
      targetKind: 'path',
      target: '/seulement',
      statusCode: 301,
      sortOrder: 0,
    })
    await s.h.server.jobs.runSearchIndexing()
    const french = { 'accept-language': FR }
    const reads = async () => ({
      item: (await s.delivery(`/content/item/${only}`, french)).status,
      sitemap: (
        await (await s.h.server.fetch(new Request('http://fr.example.com/sitemap.xml'))).text()
      ).includes('seulement'),
      search: (
        (await (await s.delivery('/search?term=Seulement', french)).json()) as { total: number }
      ).total,
      cultures: [
        ...new Set(
          (await s.db.q.selectFrom('site_search_document').select('culture').execute()).map(
            (row) => row.culture,
          ),
        ),
      ].sort(),
      redirects: (await s.db.q.selectFrom('redirect_url').select('pattern').execute()).length,
    })
    expect(await reads()).toEqual({
      item: 200,
      sitemap: true,
      search: 1,
      cultures: ['de-de', 'en-us', 'fr-fr'],
      redirects: 1,
    })
    await deleted(s, FR)
    expect(await reads()).toEqual({
      item: 404,
      sitemap: false,
      search: 0,
      cultures: ['de-de', 'en-us'],
      redirects: 0,
    })
  })

  test('Library items and schedules in it go, and the others’ stay', async () => {
    aboutMain('1122')
    const s = await site({
      type: { varies: true },
      files: {
        'components/content-types/quote.type.ts': `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const quote = blockType({
  name: 'Quote',
  allowInLibrary: true,
  variesByCulture: true,
  properties: { body: { type: textstring, name: 'Body', variesByCulture: true } },
})
`,
      },
    })
    const quote = {
      documentType: { id: await s.typeKey('quote') },
      parent: null,
      values: [EN, FR].map((culture) => ({
        alias: 'body',
        culture,
        segment: null,
        value: culture,
      })),
      variants: [EN, FR].map((culture) => ({ culture, segment: null, name: `Quote ${culture}` })),
    }
    const made = await s.done(await s.h.post(`${V1}/element`, quote), 201)
    const key = made.headers.get('umb-generated-resource') as string
    await s.done(
      await s.h.put(`${V1}/element/${key}/publish`, {
        publishSchedules: [EN, FR].map((culture) => ({ culture })),
      }),
    )
    const page = await s.page({})
    const later = new Date(Date.now() + 86_400_000).toISOString()
    await s.done(
      await s.h.put(`${V1}/document/${page}/publish`, {
        publishSchedules: [EN, FR].map((culture) => ({
          culture,
          schedule: { publishTime: null, unpublishTime: later },
        })),
      }),
    )
    const { use } = await look(s, FR)
    expect([use.libraryItems, use.libraryItemsLive, use.schedules]).toEqual([1, 1, 1])
    await deleted(s, FR)
    const element = await s.h.json<{
      values: Array<{ culture: string }>
      variants: Array<{ culture: string }>
    }>(`${V1}/element/${key}`)
    expect(element.values.map((v) => v.culture)).toEqual([EN])
    expect(element.variants.map((v) => v.culture)).toEqual([EN])
    const schedules = await s.db.q.selectFrom('content_schedule').select('language_id').execute()
    expect(schedules.map((row) => Number(row.language_id))).toEqual([await idOf(s, EN)])
  })

  test('a file another language or an earlier version uses stays', async () => {
    const s = await site()
    const item = await s.create({ [EN]: 'Hours', [FR]: 'Horaires' }, [
      await s.file(EN, 'en.png'),
      await s.file(FR, 'fr.png', { body: picture(12, 12) }),
    ])
    const [en, fr] = [await s.src(item, EN), await s.src(item, FR)]
    // English shows the French file too, as an item copied between languages does.
    await s.db.q
      .updateTable('property_value')
      .set({ text_value: JSON.stringify({ src: fr, crops: [], focalPoint: null }) })
      .where('language_id', '=', await idOf(s, EN))
      .where('text_value', 'like', `%${en}%`)
      .execute()
    expect((await look(s, FR)).use.files).toBe(0)
    await deleted(s, FR)
    expect(s.stored(fr)).toBe(true)
  })

  test('what is kept in it for a type that varies no more is counted, and goes', async () => {
    const s = await site()
    const item = await s.create({ [EN]: 'Hours', [FR]: 'Horaires' }, [
      await s.file(EN, 'en.png'),
      await s.file(FR, 'fr.png', { body: picture(12, 12) }),
    ])
    const fr = await s.src(item, FR)
    await s.retype({ varies: false })
    const { use } = await look(s, FR)
    expect([use.media, use.files]).toEqual([1, 1])
    await deleted(s, FR)
    expect(s.stored(fr)).toBe(false)
    expect((await s.held(item)).names).toEqual({ all: 'Hours' })
  })

  test('something added since the counts were shown stops it, with the counts taken again', async () => {
    const s = await site()
    await s.page({})
    const { seen } = await look(s, DE)
    await word(s, 'Late', { [DE]: 'Spät' })
    const answer = await remove(s, DE, seen)
    expect(answer.status).toBe(409)
    const body = (await answer.json()) as { code: string; deletion: View }
    expect([body.code, body.deletion.use.words]).toEqual(['changed', 1])
    expect(await idOf(s, DE)).not.toBe(0)
    await s.done(await remove(s, DE, body.deletion.seen))
  })

  test('only an administrator, and never without having been shown what goes', async () => {
    const s = await site({ type: { varies: true }, whole: true })
    await s.page({})
    const { seen } = await look(s, DE)
    const editor = await signInAsGroup(s.h, 'editor')
    expect((await editor.call(`${LANGUAGES}/${DE}/deletion`)).status).toBe(403)
    expect((await remove(s, DE, seen, editor)).status).toBe(403)
    const remote = (as: Harness, method: string, path: string) =>
      s.h.server.fetch(
        new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
          method,
          headers: { cookie: as.cookie() },
        }),
      )
    for (const [method, path] of [
      ['GET', `languages/${DE}/deletion`],
      ['DELETE', `languages/${DE}?seen=${seen}`],
    ] as const)
      expect((await remote(editor, method, path)).status).toBe(403)
    const unseen = await remove(s, DE)
    expect(unseen.status).toBe(409)
    expect(await unseen.text()).toContain('1 page')
    // The Management API asks nobody, so it deletes none in use, an administrator's either.
    expect((await s.h.del(`${V1}/language/${DE}`)).status).toBe(409)
    expect(await idOf(s, DE)).not.toBe(0)
    await s.done(await remote(s.h, 'DELETE', `languages/${DE}?seen=${seen}`))
    expect(await idOf(s, DE)).toBe(0)
  })

  test('the default, one another falls back to, and one that is not there', async () => {
    const s = await site()
    expect((await s.h.call(`${LANGUAGES}/${EN}/deletion`)).status).toBe(400)
    await s.done(
      await s.h.put(`${V1}/language/${FR}`, {
        name: 'French',
        isDefault: false,
        isMandatory: false,
        fallbackIsoCode: DE,
      }),
    )
    for (const answer of [
      await s.h.call(`${LANGUAGES}/${DE}/deletion`),
      await remove(s, DE, 'x'),
      await remove(s, EN, 'x'),
    ])
      expect(answer.status).toBe(400)
    expect((await remove(s, 'it-IT', 'x')).status).toBe(404)
  })

  test('an open workspace loses it too, and one sent or scheduled refuses it by name', async () => {
    const s = await site()
    const workspace = await s.workspace('Spring')
    const item = await s.create({ [EN]: 'Hours', [FR]: 'Horaires' }, [], { workspace })
    const view = await look(s, FR)
    expect([view.use.media, view.heldBy]).toEqual([1, []])

    const at = new Date(Date.now() + 3600_000).toISOString()
    await s.done(await s.send('POST', `${WORKSPACES}/${workspace}/publish`, { at }))
    const held = await look(s, FR)
    expect(held.heldBy).toMatchObject([{ name: 'Spring', state: 'scheduled' }])
    const answer = await remove(s, FR, held.seen)
    expect(answer.status).toBe(409)
    expect(await answer.text()).toContain('Spring')
    expect(await idOf(s, FR)).not.toBe(0)
    // German is in none of it.
    expect((await look(s, DE)).heldBy).toEqual([])

    await s.done(await s.send('POST', `${WORKSPACES}/${workspace}/unschedule`, {}))
    await deleted(s, FR)
    expect((await s.held(item, { workspace })).names).toEqual({ [EN]: 'Hours' })
  })
})

describe(`a workspace sent for approval (${dialectUnderTest})`, () => {
  afterEach(closeSites)

  test('holds the language whose words it changes', async () => {
    const s = await waiting()
    await s.ok(
      await s.call(s.admin, 'POST', `${V1}/language`, {
        isoCode: FR,
        name: 'French',
        isDefault: false,
        isMandatory: false,
        fallbackIsoCode: null,
      }),
      201,
    )
    const greeting = (translation: string) => ({
      name: 'Greeting',
      parent: null,
      translations: [{ isoCode: FR, translation }],
    })
    const made = await s.ok(
      await s.call(s.admin, 'POST', `${V1}/dictionary`, greeting('Salut')),
      201,
    )
    const word = made.headers.get('umb-generated-resource') as string
    const policy = await s.page('policy', 'Policy')
    const { key } = (await (
      await s.ok(await s.call(s.admin, 'POST', WORKSPACES, { name: 'Sale' }), 201)
    ).json()) as { key: string }
    await s.ok(await s.edit(policy, 'Policy new', key, s.admin))
    const view = () => s.admin.json<View>(`${LANGUAGES}/${FR}/deletion`)
    await s.ok(await s.call(s.admin, 'PUT', `${V1}/dictionary/${word}`, greeting('Bonjour'), key))
    expect((await view()).heldBy).toEqual([])
    const { findings } = await s.admin.json<{ findings: Array<{ id: string }> }>(
      `${WORKSPACES}/${key}/publish`,
    )
    await s.ok(
      await s.call(s.admin, 'POST', `${WORKSPACES}/${key}/send`, {
        accept: findings.map((f) => f.id),
      }),
      201,
    )
    const held = await view()
    expect(held.heldBy).toMatchObject([{ name: 'Sale', state: 'waiting' }])
    expect((await s.admin.del(`${LANGUAGES}/${FR}?seen=${held.seen}`)).status).toBe(409)
    // Approved, it is published at once, and holds nothing any more.
    await s.approve(s.people.legal, key)
    const after = await view()
    expect([after.heldBy, after.use.words]).toEqual([[], 1])
    await s.ok(await s.admin.del(`${LANGUAGES}/${FR}?seen=${after.seen}`))
  })
})
