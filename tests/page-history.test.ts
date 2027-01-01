/**
 * Story 592: a page's history by language, rolled back whole, in one language or by
 * property, and kept whole by cleanup.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { userActor } from '@crombolo/content'
import { DocumentPermissions } from '@crombolo/core'
import {
  blocksVaryByLanguage,
  ContentTypeRepository,
  currentSchemaState,
  DocumentRepository,
  restoreBlockLanguage,
  WorkspaceRepository,
} from '@crombolo/data'
import { blocksAsSeen, siteDocumentOperations } from '@crombolo/server'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { publishedAsMade } from './support/in-main.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const FILES = {
  'schema/schema.ts': SCHEMA_TS,
  'schema/languages.ts': `import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English', default: true })

export const frFR = language({ iso: 'fr-FR', name: 'French' })
`,
  'components/content-types/localised.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const localised = pageType({
  name: 'Localised',
  allowAtRoot: true,
  variesByCulture: true,
  properties: {
    title: { type: textstring, name: 'Title', variesByCulture: true },
    hero: { type: textstring, name: 'Hero' },
  },
})
`,
  'components/content-types/localised.tsx': 'export default () => <main />\n',
}

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'page-history-'))
  dirs.push(root)
  writeFiles(root, FILES)
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
    },
  })
  open.push(h)
  const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('localised'))?.key as string
  type Values = { en: string; fr: string; hero: string }
  const body = (v: Values, names = { en: 'Home', fr: 'Accueil' }) => ({
    template: null,
    values: [
      { alias: 'title', culture: 'en-US', segment: null, value: v.en },
      { alias: 'title', culture: 'fr-FR', segment: null, value: v.fr },
      { alias: 'hero', culture: null, segment: null, value: v.hero },
    ],
    variants: [
      { culture: 'en-US', segment: null, name: names.en },
      { culture: 'fr-FR', segment: null, name: names.fr },
    ],
  })
  const create = async (v: Values) => {
    const made = await h.post(`${V1}/document`, {
      ...body(v),
      documentType: { id: typeKey },
      parent: null,
    })
    expect(made.status, await made.clone().text()).toBe(201)
    return made.headers.get('umb-generated-resource') as string
  }
  const save = async (key: string, v: Values, names?: { en: string; fr: string }) => {
    const saved = await h.put(`${V1}/document/${key}`, body(v, names))
    expect(saved.status, await saved.clone().text()).toBe(200)
  }
  const publish = async (key: string, cultures: string[]) => {
    const done = await h.put(`${V1}/document/${key}/publish`, {
      publishSchedules: cultures.map((culture) => ({ culture })),
    })
    expect(done.status, await done.clone().text()).toBe(200)
  }
  const state = await currentSchemaState(h.server.db)
  const repo = new DocumentRepository(h.server.db, {
    nodeState: { version: state.version, revision: state.revision },
  })
  const values = async (key: string) => {
    const doc = await repo.byKey(key)
    const of = (alias: string, culture: string | null) =>
      doc?.values.find((v) => v.alias === alias && v.culture === culture)?.value
    return {
      en: of('title', 'en-US'),
      fr: of('title', 'fr-FR'),
      hero: of('hero', null),
      names: Object.fromEntries((doc?.variants ?? []).map((v) => [v.culture, v.name])),
    }
  }
  return { h, create, save, publish, repo, values }
}

describe(`a page's history by language (${dialectUnderTest}, story 592)`, () => {
  test('each version names the properties it changed in each language, and what it published', async () => {
    aboutMain('1123')
    const { create, save, publish, repo } = await site()
    const key = await create({ en: 'Hello', fr: 'Bonjour', hero: 'a.jpg' })
    await save(key, { en: 'Hello', fr: 'Salut', hero: 'a.jpg' })
    await save(key, { en: 'Hello', fr: 'Salut', hero: 'b.jpg' }, { en: 'Home', fr: 'Maison' })
    await publish(key, ['fr-FR'])
    const history = await repo.history(key)
    expect(history?.varies).toBe(true)
    const [made, french, shared, published] = history?.versions ?? []
    expect(made?.changes).toEqual(
      expect.arrayContaining([
        { alias: 'title', culture: 'en-US' },
        { alias: 'title', culture: 'fr-FR' },
        { alias: 'hero', culture: null },
      ]),
    )
    expect(french?.changes).toEqual([{ alias: 'title', culture: 'fr-FR' }])
    expect(shared?.changes).toEqual(
      expect.arrayContaining([
        { alias: 'hero', culture: null },
        { alias: '@name', culture: 'fr-FR' },
      ]),
    )
    expect(published?.kind).toBe('publish')
    expect(published?.cultures).toEqual(['fr-FR'])
    expect(history?.live.cultures).toEqual({ 'fr-FR': published?.id as string })
  })
})

const HISTORY = `${BACKOFFICE}/crombolo/api/history/content`

describe(`the History tab's answers (${dialectUnderTest}, story 592)`, () => {
  test('one language lists only the versions that touched it and its changes; the draft always', async () => {
    aboutMain('1123')
    const { h, create, save, publish } = await site()
    const key = await create({ en: 'Hello', fr: 'Bonjour', hero: 'a.jpg' })
    await save(key, { en: 'Hi', fr: 'Bonjour', hero: 'a.jpg' })
    await save(key, { en: 'Hi', fr: 'Salut', hero: 'a.jpg' })
    await publish(key, ['fr-FR'])
    await save(key, { en: 'Hi', fr: 'Salut', hero: 'b.jpg' })
    type Answer = {
      varies: boolean
      languages: Array<{ culture: string; name: string }>
      versions: Array<{
        id: string
        draft: boolean
        kind: string
        liveIn: string[]
        changes: Array<{ property: string; name: string; culture: string | null }>
      }>
      events: unknown[]
      total: number
    }
    const all = await h.json<Answer>(`${HISTORY}/${key}/history`)
    expect(all.varies).toBe(true)
    expect(all.languages.map((l) => l.name)).toEqual(['English', 'French'])
    expect(all.versions.map((v) => v.kind)).toEqual(['save', 'publish', 'save', 'save', 'save'])
    expect(all.versions[1]?.liveIn).toEqual(['fr-FR'])
    const french = await h.json<Answer>(`${HISTORY}/${key}/history?show=fr-FR`)
    // The draft, the publish, the French save and the first save.
    expect(french.versions.map((v) => v.kind)).toEqual(['save', 'publish', 'save', 'save'])
    expect(french.versions[0]?.changes).toEqual([])
    expect(french.versions[2]?.changes).toEqual([
      { property: 'title', name: 'Title', culture: 'fr-FR' },
    ])
    const shared = await h.json<Answer>(`${HISTORY}/${key}/history?show=shared`)
    expect(shared.versions[0]?.changes).toEqual([{ property: 'hero', name: 'Hero', culture: null }])
    const paged = await h.json<Answer>(`${HISTORY}/${key}/history?take=2`)
    expect(paged.versions).toHaveLength(2)
    expect(paged.total).toBe(5)
  })

  test('an unpublish, which makes no version, is listed as an event', async () => {
    aboutMain('1123')
    const { h, create, publish } = await site()
    const key = await create({ en: 'Hello', fr: 'Bonjour', hero: 'a.jpg' })
    await publish(key, ['en-US', 'fr-FR'])
    const done = await h.put(`${V1}/document/${key}/unpublish`, { cultures: ['fr-FR'] })
    expect(done.status, await done.clone().text()).toBe(200)
    const history = await h.json<{ events: Array<{ text: string }> }>(`${HISTORY}/${key}/history`)
    expect(history.events.map((e) => e.text)).toEqual(['Unpublished'])
  })

  test('two versions compare in one language with what is shared, the draft by default', async () => {
    const { h, create, save } = await site()
    const key = await create({ en: 'Hello', fr: 'Bonjour', hero: 'a.jpg' })
    await save(key, { en: 'Hi', fr: 'Salut', hero: 'b.jpg' })
    const history = await h.json<{ versions: Array<{ id: string }> }>(`${HISTORY}/${key}/history`)
    const first = history.versions.at(-1)?.id as string
    type Row = {
      property: string
      culture: string | null
      from: unknown
      to: unknown
      same: boolean
    }
    const french = await h.json<{ to: string; rows: Row[] }>(
      `${HISTORY}/${key}/compare?from=${first}&show=fr-FR`,
    )
    expect(french.to).toBe('draft')
    const differ = french.rows.filter((r) => !r.same)
    expect(differ.map((r) => [r.property, r.culture, r.from, r.to])).toEqual([
      ['hero', null, 'a.jpg', 'b.jpg'],
      ['title', 'fr-FR', 'Bonjour', 'Salut'],
    ])
    const all = await h.json<{ rows: Row[] }>(`${HISTORY}/${key}/compare?from=${first}`)
    expect(all.rows.filter((r) => !r.same).map((r) => r.culture)).toEqual([null, 'en-US', 'fr-FR'])
    const refused = await h.call(`${HISTORY}/${key}/compare?from=nine`)
    expect(refused.status).toBe(400)
  })

  test('a restore from the tab brings back one language as a draft, nothing published', async () => {
    const { h, create, save, values } = await site()
    const key = await create({ en: 'Hello', fr: 'Bonjour', hero: 'a.jpg' })
    await save(key, { en: 'Hi', fr: 'Salut', hero: 'b.jpg' })
    const history = await h.json<{ versions: Array<{ id: string }> }>(`${HISTORY}/${key}/history`)
    const first = history.versions.at(-1)?.id as string
    const done = await h.post(`${HISTORY}/versions/${first}/rollback`, { cultures: ['fr-FR'] })
    expect(done.status, await done.clone().text()).toBe(200)
    expect(await done.json()).toMatchObject({ published: false, cultures: ['fr-FR'] })
    expect(await values(key)).toMatchObject({ en: 'Hi', fr: 'Bonjour', hero: 'b.jpg' })
    const bad = await h.post(`${HISTORY}/versions/${first}/rollback`, {
      properties: [{ alias: 1 }],
    })
    expect(bad.status).toBe(400)
  })
})

describe(`rolling back part of a version (${dialectUnderTest}, story 592)`, () => {
  test('one language comes back alone; the other and what they share are left', async () => {
    const { create, save, repo, values } = await site()
    const key = await create({ en: 'Hello', fr: 'Bonjour', hero: 'a.jpg' })
    const first = (await repo.history(key))?.versions[0]?.id as string
    await save(key, { en: 'Hi', fr: 'Salut', hero: 'b.jpg' }, { en: 'Start', fr: 'Maison' })
    expect(await repo.rollbackPlan(first, { cultures: ['fr-FR'] })).toMatchObject({
      key,
      cultures: ['fr-FR'],
      shared: false,
    })
    await repo.rollback(first, { scope: { cultures: ['fr-FR'] } })
    expect(await values(key)).toEqual({
      en: 'Hi',
      fr: 'Bonjour',
      hero: 'b.jpg',
      names: { 'en-US': 'Start', 'fr-FR': 'Accueil' },
    })
    const latest = (await repo.history(key))?.versions.at(-1)
    expect(latest?.kind).toBe('rollback')
    expect(latest?.cultures).toEqual(['fr-FR'])
  })

  test('chosen properties come back, a shared one among them; the rest are left', async () => {
    const { create, save, repo, values } = await site()
    const key = await create({ en: 'Hello', fr: 'Bonjour', hero: 'a.jpg' })
    const first = (await repo.history(key))?.versions[0]?.id as string
    await save(key, { en: 'Hi', fr: 'Salut', hero: 'b.jpg' })
    const scope = {
      properties: [
        { alias: 'hero', culture: null },
        { alias: 'title', culture: 'en-US' },
      ],
    }
    expect(await repo.rollbackPlan(first, scope)).toMatchObject({
      key,
      cultures: ['en-US'],
      shared: true,
    })
    await repo.rollback(first, { scope })
    expect(await values(key)).toMatchObject({ en: 'Hello', fr: 'Salut', hero: 'a.jpg' })
  })

  test('the whole version comes back in every language, as before', async () => {
    const { create, save, repo, values } = await site()
    const key = await create({ en: 'Hello', fr: 'Bonjour', hero: 'a.jpg' })
    const first = (await repo.history(key))?.versions[0]?.id as string
    await save(key, { en: 'Hi', fr: 'Salut', hero: 'b.jpg' }, { en: 'Start', fr: 'Maison' })
    expect(await repo.rollbackPlan(first)).toMatchObject({
      key,
      cultures: ['en-US', 'fr-FR'],
      shared: true,
    })
    await repo.rollback(first)
    expect(await values(key)).toEqual({
      en: 'Hello',
      fr: 'Bonjour',
      hero: 'a.jpg',
      names: { 'en-US': 'Home', 'fr-FR': 'Accueil' },
    })
  })
})

describe(`who may restore what (${dialectUnderTest}, story 592)`, () => {
  const french = userActor({
    id: '00000000-0000-0000-0000-0000000005a2',
    name: 'Translator',
    isAdmin: false,
    allowedSections: ['Umb.Section.Content'],
    hasAccessToAllLanguages: false,
    languages: ['fr-FR'],
    startNodes: { document: { root: true, keys: [] }, media: { root: true, keys: [] } },
    groups: [
      {
        key: '00000000-0000-0000-0000-0000000005a3',
        alias: 'translators',
        defaults: Object.values(DocumentPermissions),
        granular: new Map(),
      },
    ],
  })

  test('an editor of one language restores it, and is refused the whole version, naming the other', async () => {
    const { h, create, save, values } = await site()
    const key = await create({ en: 'Hello', fr: 'Bonjour', hero: 'a.jpg' })
    await save(key, { en: 'Hi', fr: 'Salut', hero: 'a.jpg' })
    const first = (
      await h.json<{ versions: Array<{ id: string }> }>(`${HISTORY}/${key}/history`)
    ).versions.at(-1)?.id as string
    const { operations } = await siteDocumentOperations(h.server.db, h.server.config)
    const whole = await operations.rollback(french, first, { overwrite: true })
    expect(whole.ok).toBe(false)
    if (!whole.ok)
      expect(whole.reason).toBe(
        'You may not edit en-US, so this version cannot be restored whole. Restore your own languages alone.',
      )
    const english = await operations.rollback(
      french,
      first,
      { overwrite: true },
      { cultures: ['en-US'] },
    )
    expect(english.ok).toBe(false)
    if (!english.ok) expect(english.reason).toBe('You may not edit en-US.')
    const opened = await new WorkspaceRepository(h.server.db).open({
      name: 'French',
      ownerKey: '00000000-0000-0000-0000-0000000005a2',
    })
    const there = await siteDocumentOperations(h.server.db, h.server.config, { workspace: opened })
    const own = await there.operations.rollback(
      french,
      first,
      { overwrite: true },
      { cultures: ['fr-FR'] },
    )
    expect(own.ok).toBe(true)
    await publishedAsMade(h, opened.key)
    expect(await values(key)).toMatchObject({ en: 'Hi', fr: 'Bonjour' })
  })

  test("the Management API's rollback restores the one language ?culture= names", async () => {
    const { h, create, save, values } = await site()
    const key = await create({ en: 'Hello', fr: 'Bonjour', hero: 'a.jpg' })
    await save(key, { en: 'Hi', fr: 'Salut', hero: 'b.jpg' })
    const first = (
      await h.json<{ versions: Array<{ id: string }> }>(`${HISTORY}/${key}/history`)
    ).versions.at(-1)?.id as string
    const done = await h.post(`${V1}/document-version/${first}/rollback?culture=fr-FR`, {})
    expect(done.status, await done.clone().text()).toBe(200)
    expect(await values(key)).toMatchObject({ en: 'Hi', fr: 'Bonjour', hero: 'b.jpg' })
  })
})

describe(`cleanup keeps the history whole (${dialectUnderTest}, story 592)`, () => {
  test('every version once live is kept, and each save removed leaves a record', async () => {
    aboutMain('1123')
    const { h, create, save, publish, repo } = await site()
    const key = await create({ en: 'One', fr: 'Un', hero: 'a.jpg' })
    await publish(key, ['en-US', 'fr-FR'])
    await save(key, { en: 'Two', fr: 'Un', hero: 'a.jpg' })
    await save(key, { en: 'Three', fr: 'Un', hero: 'a.jpg' })
    await publish(key, ['en-US', 'fr-FR'])
    await save(key, { en: 'Four', fr: 'Un', hero: 'a.jpg' })
    const before = (await repo.history(key))?.versions ?? []
    const day = 24 * 60 * 60_000
    for (const v of before)
      await h.server.db.exec('UPDATE content_version SET version_date = ? WHERE id = ?', [
        new Date(Date.now() - 400 * day).toISOString(),
        Number(v.id),
      ])
    const published = before.filter((v) => v.kind === 'publish').map((v) => v.id)
    expect(published).toHaveLength(2)
    const read = async (id: string) => (await repo.atVersion(id))?.document.values
    const reads = Object.fromEntries(
      await Promise.all(published.map(async (id) => [id, await read(id)] as const)),
    )

    await h.server.jobs.runVersionCleanup(new Date())
    const after = await repo.history(key)
    const kept = after?.versions.map((v) => v.id) ?? []
    for (const id of published) expect(kept).toContain(id)
    for (const id of published) expect(await read(id)).toEqual(reads[id])
    const removed = before.map((v) => v.id).filter((id) => !kept.includes(id))
    expect(removed.length).toBeGreaterThan(0)
    expect(after?.records.map((r) => r.versionId)).toEqual(removed)
    const twoThree = after?.records.find((r) =>
      r.changes.some((c) => c.alias === 'title' && c.culture === 'en-US'),
    )
    expect(twoThree).toBeDefined()
  })
})

describe('one language of a shared block list (story 592)', () => {
  const value = (blocks: Array<{ key: string; en?: string; fr?: string; shared?: string }>) => ({
    layout: { 'Umbraco.BlockList': blocks.map((b) => ({ contentKey: b.key })) },
    contentData: blocks.map((b) => ({
      key: b.key,
      contentTypeKey: 't',
      values: [
        ...(b.en ? [{ alias: 'heading', culture: 'en-US', segment: null, value: b.en }] : []),
        ...(b.fr ? [{ alias: 'heading', culture: 'fr-FR', segment: null, value: b.fr }] : []),
        ...(b.shared ? [{ alias: 'image', culture: null, segment: null, value: b.shared }] : []),
      ],
    })),
    settingsData: [],
    expose: blocks.flatMap((b) => [
      ...(b.en ? [{ contentKey: b.key, culture: 'en-US', segment: null }] : []),
      ...(b.fr ? [{ contentKey: b.key, culture: 'fr-FR', segment: null }] : []),
    ]),
  })

  test('is known by its blocks varying', () => {
    expect(blocksVaryByLanguage(JSON.stringify(value([{ key: 'a', en: 'A' }])))).toBe(true)
    expect(blocksVaryByLanguage(JSON.stringify(value([{ key: 'a', shared: 'x' }])))).toBe(false)
    expect(blocksVaryByLanguage('plain text')).toBe(false)
  })

  test('takes that language’s text back, keeping the others and the shared values', () => {
    const then = value([{ key: 'a', en: 'Old', fr: 'Vieux', shared: 'x.jpg' }])
    const now = value([{ key: 'a', en: 'New', fr: 'Neuf', shared: 'y.jpg' }])
    const merged = restoreBlockLanguage(now, then, 'fr-FR') as ReturnType<typeof value>
    expect(merged.contentData[0]?.values).toEqual(
      expect.arrayContaining([
        { alias: 'heading', culture: 'en-US', segment: null, value: 'New' },
        { alias: 'heading', culture: 'fr-FR', segment: null, value: 'Vieux' },
        { alias: 'image', culture: null, segment: null, value: 'y.jpg' },
      ]),
    )
    expect(merged.contentData[0]?.values).toHaveLength(3)
  })

  test('a block gone since comes back for that language alone; one added since is hidden from it', () => {
    const then = value([
      { key: 'a', en: 'A', fr: 'A-fr' },
      { key: 'gone', en: 'G', fr: 'G-fr' },
    ])
    const now = value([
      { key: 'a', en: 'A', fr: 'A-fr' },
      { key: 'added', en: 'N', fr: 'N-fr' },
    ])
    const merged = restoreBlockLanguage(JSON.stringify(now), JSON.stringify(then), 'fr-FR')
    const out = JSON.parse(merged as string) as ReturnType<typeof value>
    expect(out.layout['Umbraco.BlockList']?.map((l) => l.contentKey)).toEqual([
      'a',
      'added',
      'gone',
    ])
    const shown = (culture: string) =>
      out.expose.filter((e) => e.culture === culture).map((e) => e.contentKey)
    expect(shown('fr-FR').sort()).toEqual(['a', 'gone'])
    expect(shown('en-US').sort()).toEqual(['a', 'added'])
    expect(out.contentData.find((d) => d.key === 'gone')?.values).toEqual([
      { alias: 'heading', culture: 'fr-FR', segment: null, value: 'G-fr' },
    ])
  })

  test('anything else is left as it is', () => {
    expect(restoreBlockLanguage('text', 'other', 'fr-FR')).toBe('text')
  })
})

describe('a shared block list compared in a language (story 592)', () => {
  const list = {
    layout: { 'Umbraco.BlockList': [{ contentKey: 'a' }, { contentKey: 'b' }] },
    contentData: [
      {
        key: 'a',
        values: [
          { alias: 'title', culture: 'en-US', value: 'Hello' },
          { alias: 'title', culture: 'fr-FR', value: 'Bonjour' },
          { alias: 'link', culture: null, value: '/x' },
        ],
      },
      { key: 'b', values: [{ alias: 'title', culture: 'en-US', value: 'English only' }] },
    ],
    settingsData: [],
    expose: [
      { contentKey: 'a', culture: 'en-US' },
      { contentKey: 'a', culture: 'fr-FR' },
      { contentKey: 'b', culture: 'en-US' },
    ],
  }
  type Seen = typeof list

  test('one language sees its own text, and no block hidden from it', () => {
    const seen = blocksAsSeen(list, 'fr-FR') as Seen
    expect(seen.layout['Umbraco.BlockList']).toEqual([{ contentKey: 'a' }])
    expect(seen.contentData.map((d) => d.values.map((v) => v.value))).toEqual([['Bonjour', '/x']])
  })

  test('all languages keeps each one’s text apart, and says where a block shows', () => {
    const seen = blocksAsSeen(list, 'all') as Seen
    expect(seen.contentData[0]?.values.map((v) => [v.alias, v.value])).toEqual([
      ['title (en-US)', 'Hello'],
      ['title (fr-FR)', 'Bonjour'],
      ['link', '/x'],
      ['Shown in', 'en-US, fr-FR'],
    ])
  })

  test('a list that does not vary is left as it is', () => {
    const plain = { contentData: [{ key: 'a', values: [{ alias: 't', culture: null }] }] }
    expect(blocksAsSeen(plain, 'fr-FR')).toBe(plain)
  })
})
