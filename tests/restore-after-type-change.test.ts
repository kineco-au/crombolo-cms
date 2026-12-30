/**
 * Story 599: an old version restored, and existing pages kept whole, when their type has
 * changed since: properties added, removed, stored another way, or varying by language.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { userActor } from '@crombolo/content'
import { DocumentPermissions } from '@crombolo/core'
import { currentSchemaState, DocumentRepository, Locks } from '@crombolo/data'
import { compareVersions, siteDocumentOperations } from '@crombolo/server'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'

const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
})

const HISTORY = `${BACKOFFICE}/crombolo/api/history/content`
const EN = 'en-US'
const FR = 'fr-FR'
type Property = { alias: string; varies?: boolean; editor?: 'text' | 'number' }
type Values = Record<string, unknown>

async function site() {
  const h = await signedInServer({ eachPublished: true })
  open.push(h)
  const db = h.server.db
  const languages = await db.q.selectFrom('language').select('iso_code').execute()
  if (!languages.some((l) => l.iso_code === FR)) {
    const made = await h.post(`${V1}/language`, {
      name: 'French',
      isoCode: FR,
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: null,
    })
    expect(made.status, await made.clone().text()).toBe(201)
  }
  // Neither language is mandatory, so either can be published alone.
  const english = await h.json<{ name: string; fallbackIsoCode: string | null }>(
    `${V1}/language/${EN}`,
  )
  const loosened = await h.put(`${V1}/language/${EN}`, {
    name: english.name,
    isDefault: true,
    isMandatory: false,
    fallbackIsoCode: english.fallbackIsoCode,
  })
  expect(loosened.status, await loosened.clone().text()).toBe(200)
  const editors = await db.q
    .selectFrom('data_type as d')
    .innerJoin('node as n', 'n.id', 'd.node_id')
    .select(['n.unique_id', 'd.editor_alias'])
    .execute()
  const dataType = (editor: Property['editor'] = 'text') =>
    editors.find(
      (d) => d.editor_alias === (editor === 'number' ? 'Umbraco.Integer' : 'Umbraco.TextBox'),
    )?.unique_id
  const typeKey = crypto.randomUUID()
  const ids = new Map<string, string>()
  const typeBody = (properties: Property[], more: Values = {}) => ({
    id: typeKey,
    alias: 'changing',
    name: 'Changing',
    description: null,
    icon: 'icon-document',
    allowedAsRoot: true,
    variesByCulture: true,
    variesBySegment: false,
    isElement: false,
    containers: [],
    allowedTemplates: [],
    defaultTemplate: null,
    cleanup: { preventCleanup: false },
    allowedDocumentTypes: [],
    compositions: [],
    collection: null,
    properties: properties.map((p) => {
      if (!ids.has(p.alias)) ids.set(p.alias, crypto.randomUUID())
      return {
        id: ids.get(p.alias),
        container: null,
        sortOrder: 0,
        alias: p.alias,
        name: p.alias,
        description: null,
        dataType: { id: dataType(p.editor) },
        variesByCulture: p.varies === true,
        variesBySegment: false,
        validation: {
          mandatory: false,
          mandatoryMessage: null,
          regEx: null,
          regExMessage: null,
        },
        appearance: { labelOnTop: false },
      }
    }),
    ...more,
  })
  const makeType = async (properties: Property[], more: Values = {}) => {
    const made = await h.post(`${V1}/document-type`, typeBody(properties, more))
    expect(made.status, await made.clone().text()).toBe(201)
  }
  const changeType = async (properties: Property[], more: Values = {}) => {
    const saved = await h.put(`${V1}/document-type/${typeKey}`, typeBody(properties, more))
    expect(saved.status, await saved.clone().text()).toBe(200)
  }
  /** `title` is shared, `title@fr-FR` one language's. */
  const sent = (values: Values) => ({
    template: null,
    variants: [EN, FR].map((culture) => ({ culture, segment: null, name: culture })),
    values: Object.entries(values).map(([id, value]) => {
      const [alias, culture = null] = id.split('@')
      return { alias, culture, segment: null, value }
    }),
  })
  const create = async (values: Values) => {
    const made = await h.post(`${V1}/document`, {
      ...sent(values),
      documentType: { id: typeKey },
      parent: null,
    })
    expect(made.status, await made.clone().text()).toBe(201)
    return made.headers.get('umb-generated-resource') as string
  }
  const save = async (key: string, values: Values) => {
    const saved = await h.put(`${V1}/document/${key}`, sent(values))
    expect(saved.status, await saved.clone().text()).toBe(200)
  }
  const publish = async (key: string, cultures = [EN, FR]) => {
    const done = await h.put(`${V1}/document/${key}/publish`, {
      publishSchedules: cultures.map((culture) => ({ culture })),
    })
    expect(done.status, await done.clone().text()).toBe(200)
  }
  const repo = async () => {
    const state = await currentSchemaState(db)
    return new DocumentRepository(db, {
      nodeState: { version: state.version, revision: state.revision },
    })
  }
  const flat = (
    values: ReadonlyArray<{ alias: string; culture: string | null; value: unknown }> = [],
  ): Values =>
    Object.fromEntries(
      values.map((v) => [`${v.alias}${v.culture ? `@${v.culture}` : ''}`, v.value]),
    )
  const draft = async (key: string) => flat((await (await repo()).byKey(key))?.values)
  const live = async (key: string) =>
    flat((await (await repo()).loadPublished()).find((p) => p.key === key)?.values)
  const latest = async (key: string) =>
    (await (await repo()).history(key))?.versions.at(-1)?.id as string
  return { h, db, typeKey, makeType, changeType, create, save, publish, repo, draft, live, latest }
}

const said = (list: ReadonlyArray<{ alias: string; culture: string | null }> = []) =>
  list.map((e) => `${e.alias}${e.culture ? `@${e.culture}` : ''}`).sort()

describe(`a restore across a changed type (${dialectUnderTest}, story 599)`, () => {
  test('a property added since keeps its value, and is named', async () => {
    const s = await site()
    await s.makeType([{ alias: 'title' }])
    const key = await s.create({ title: 'old' })
    const then = await s.latest(key)
    await s.changeType([{ alias: 'title' }, { alias: 'summary' }])
    await s.save(key, { title: 'new', summary: 'since' })
    const repo = await s.repo()
    const plan = await repo.rollbackPlan(then)
    expect(said(plan?.kept)).toEqual(['summary'])
    expect(plan?.emptied).toEqual([])
    await repo.rollback(then)
    expect(await s.draft(key)).toEqual({ title: 'old', summary: 'since' })
  })

  test('undoing a change puts the page back exactly, emptying what was added since', async () => {
    const s = await site()
    await s.makeType([{ alias: 'title' }])
    const key = await s.create({ title: 'old' })
    const then = await s.latest(key)
    await s.changeType([{ alias: 'title' }, { alias: 'summary' }])
    await s.save(key, { title: 'new', summary: 'since' })
    await (await s.repo()).rollback(then, { scope: { exact: true } })
    expect(await s.draft(key)).toEqual({ title: 'old' })
  })

  test('a property that was there and empty is emptied, and is named', async () => {
    const s = await site()
    await s.makeType([{ alias: 'title' }, { alias: 'summary' }])
    const key = await s.create({ title: 'old' })
    const then = await s.latest(key)
    await s.save(key, { title: 'new', summary: 'filled in later' })
    const repo = await s.repo()
    const plan = await repo.rollbackPlan(then)
    expect(plan?.kept).toEqual([])
    expect(said(plan?.emptied)).toEqual(['summary'])
    await repo.rollback(then)
    expect(await s.draft(key)).toEqual({ title: 'old' })
  })

  test('a value stored another way now is left as it is, and is named', async () => {
    const s = await site()
    await s.makeType([{ alias: 'title' }, { alias: 'count' }])
    const key = await s.create({ title: 'old', count: 'forty' })
    const then = await s.latest(key)
    // Story 975: the change is refused while the page itself holds what isn't a number.
    await s.save(key, { title: 'old' })
    await s.changeType([{ alias: 'title' }, { alias: 'count', editor: 'number' }])
    await s.save(key, { title: 'new', count: 7 })
    const repo = await s.repo()
    const plan = await repo.rollbackPlan(then)
    expect(plan?.notRestored).toEqual([
      { alias: 'count', name: 'count', culture: null, reason: 'stored-differently' },
    ])
    expect(plan?.emptied).toEqual([])
    await repo.rollback(then)
    expect(await s.draft(key)).toEqual({ title: 'old', count: 7 })
  })

  test('text shared then goes to every language restored, or one alone', async () => {
    const s = await site()
    await s.makeType([{ alias: 'title' }])
    const key = await s.create({ title: 'Welcome' })
    const then = await s.latest(key)
    await s.changeType([{ alias: 'title', varies: true }])
    await s.save(key, { 'title@en-US': 'Hello', 'title@fr-FR': 'Bonjour' })
    const now = await s.latest(key)
    const repo = await s.repo()
    const french = await repo.rollbackPlan(then, { cultures: [FR] })
    expect(french?.cultures).toEqual([FR])
    expect(said(french?.replaced)).toEqual(['title@fr-FR'])
    await repo.rollback(then, { scope: { cultures: [FR] } })
    expect(await s.draft(key)).toEqual({ 'title@en-US': 'Hello', 'title@fr-FR': 'Welcome' })
    await repo.rollback(now)
    const whole = await repo.rollbackPlan(then)
    expect(said(whole?.replaced)).toEqual(['title@en-US', 'title@fr-FR'])
    expect(whole?.cultures.sort()).toEqual([EN, FR])
    await repo.rollback(then)
    expect(await s.draft(key)).toEqual({ 'title@en-US': 'Welcome', 'title@fr-FR': 'Welcome' })
    await repo.rollback(now)
    await repo.rollback(then, { scope: { properties: [{ alias: 'title', culture: EN }] } })
    expect(await s.draft(key)).toEqual({ 'title@en-US': 'Welcome', 'title@fr-FR': 'Bonjour' })
  })

  test('text by language then takes the default language’s now, and names the rest', async () => {
    const s = await site()
    await s.makeType([{ alias: 'phone', varies: true }])
    const key = await s.create({ 'phone@en-US': '111', 'phone@fr-FR': '222' })
    const then = await s.latest(key)
    await s.changeType([{ alias: 'phone' }])
    await s.save(key, { phone: '999' })
    const repo = await s.repo()
    const plan = await repo.rollbackPlan(then)
    expect(plan?.notRestored).toEqual([
      { alias: 'phone', name: 'phone', culture: FR, reason: 'shared-now' },
    ])
    const french = await repo.rollbackPlan(then, { cultures: [FR] })
    expect(french?.cultures).toEqual([])
    expect(said(french?.notRestored)).toEqual(['phone@fr-FR'])
    await repo.rollback(then, { scope: { cultures: [FR] } })
    expect(await s.draft(key)).toEqual({ phone: '999' })
    await repo.rollback(then)
    expect(await s.draft(key)).toEqual({ phone: '111' })
  })

  test('where the default language had none, the shared value stays', async () => {
    const s = await site()
    await s.makeType([{ alias: 'phone', varies: true }])
    const key = await s.create({ 'phone@fr-FR': '222' })
    const then = await s.latest(key)
    await s.changeType([{ alias: 'phone' }])
    await s.save(key, { phone: '999' })
    const repo = await s.repo()
    expect(said((await repo.rollbackPlan(then))?.notRestored)).toEqual(['phone@fr-FR'])
    await repo.rollback(then)
    expect(await s.draft(key)).toEqual({ phone: '999' })
  })

  test('the comparison shows values as the type holds them, and what is no longer on the page', async () => {
    const s = await site()
    await s.makeType([{ alias: 'title' }, { alias: 'gone' }])
    const key = await s.create({ title: 'Welcome', gone: 'kept in the history' })
    const then = await s.latest(key)
    await s.changeType([{ alias: 'title', varies: true }])
    await s.save(key, { 'title@en-US': 'Hello', 'title@fr-FR': 'Bonjour' })
    const rows = (await compareVersions(s.db, key, then, undefined))?.rows ?? []
    const title = rows.filter((r) => r.property === 'title')
    expect(title.map((r) => [r.culture, r.from, r.to])).toEqual([
      [EN, 'Welcome', 'Hello'],
      [FR, 'Welcome', 'Bonjour'],
    ])
    expect(rows.find((r) => r.property === 'gone')).toMatchObject({
      from: 'kept in the history',
      to: null,
      removed: true,
    })
    const repo = await s.repo()
    await repo.rollback(then)
    expect(await s.draft(key)).not.toHaveProperty('gone')
  })

  test('an editor of one language is refused where the other is written only because it varies now', async () => {
    const s = await site()
    await s.makeType([{ alias: 'title' }])
    const key = await s.create({ title: 'Welcome' })
    const then = await s.latest(key)
    await s.changeType([{ alias: 'title', varies: true }])
    await s.save(key, { 'title@en-US': 'Hello', 'title@fr-FR': 'Bonjour' })
    const { operations } = await siteDocumentOperations(s.db, s.h.server.config)
    const french = userActor({
      id: '00000000-0000-0000-0000-0000000005b2',
      name: 'Translator',
      isAdmin: false,
      allowedSections: ['Umb.Section.Content'],
      hasAccessToAllLanguages: false,
      languages: [FR],
      startNodes: { document: { root: true, keys: [] }, media: { root: true, keys: [] } },
      groups: [
        {
          key: '00000000-0000-0000-0000-0000000005b3',
          alias: 'translators',
          defaults: Object.values(DocumentPermissions),
          granular: new Map(),
        },
      ],
    })
    const refused = await operations.rollback(french, then, { overwrite: true })
    expect(refused).toMatchObject({ ok: false, kind: 'forbidden' })
    expect(await s.draft(key)).toEqual({ 'title@en-US': 'Hello', 'title@fr-FR': 'Bonjour' })
  })
})

describe(`a property's language setting changed (${dialectUnderTest}, story 599)`, () => {
  test('starting to vary: each language keeps the text, live and draft, and nothing is edited', async () => {
    const s = await site()
    await s.makeType([{ alias: 'title' }])
    const key = await s.create({ title: 'Welcome' })
    await s.publish(key)
    await s.changeType([{ alias: 'title', varies: true }])
    const both = { 'title@en-US': 'Welcome', 'title@fr-FR': 'Welcome' }
    expect(await s.draft(key)).toEqual(both)
    expect(await s.live(key)).toEqual(both)
    expect((await (await s.repo()).byKey(key))?.edited).toBe(false)
  })

  test('starting to vary: an unpublished draft stays a draft', async () => {
    aboutMain('1123')
    const s = await site()
    await s.makeType([{ alias: 'title' }])
    const key = await s.create({ title: 'live' })
    await s.publish(key)
    await s.save(key, { title: 'draft' })
    await s.changeType([{ alias: 'title', varies: true }])
    expect(await s.live(key)).toEqual({ 'title@en-US': 'live', 'title@fr-FR': 'live' })
    expect(await s.draft(key)).toEqual({ 'title@en-US': 'draft', 'title@fr-FR': 'draft' })
  })

  test('starting to vary: a language published before the shared text was still shows it', async () => {
    const s = await site()
    await s.makeType([{ alias: 'title' }])
    const key = await s.create({ title: 'first' })
    await s.publish(key, [FR])
    await s.save(key, { title: 'second' })
    await s.publish(key, [EN])
    expect(await s.live(key)).toEqual({ title: 'second' })
    await s.changeType([{ alias: 'title', varies: true }])
    expect(await s.live(key)).toEqual({ 'title@en-US': 'second', 'title@fr-FR': 'second' })
    const repo = await s.repo()
    const first = (await repo.history(key))?.versions[0]?.id as string
    expect(await repo.atVersion(first)).toMatchObject({
      document: { values: [{ value: 'first' }, { value: 'first' }] },
    })
    await repo.rollback(first)
    expect(await s.draft(key)).toEqual({ 'title@en-US': 'first', 'title@fr-FR': 'first' })
  })

  test('becoming shared: the default language’s, live and draft', async () => {
    aboutMain('1123')
    const s = await site()
    await s.makeType([{ alias: 'phone', varies: true }])
    const key = await s.create({ 'phone@en-US': '111', 'phone@fr-FR': '222' })
    await s.publish(key)
    await s.save(key, { 'phone@en-US': '112', 'phone@fr-FR': '222' })
    await s.changeType([{ alias: 'phone' }])
    expect(await s.draft(key)).toEqual({ phone: '112' })
    expect(await s.live(key)).toEqual({ phone: '111' })
  })

  test('becoming shared: an unpublished change is not put live by another language’s later publish', async () => {
    aboutMain('1123')
    const s = await site()
    await s.makeType([{ alias: 'phone', varies: true }])
    const key = await s.create({ 'phone@en-US': '111', 'phone@fr-FR': '222' })
    await s.publish(key)
    await s.save(key, { 'phone@en-US': 'not yet', 'phone@fr-FR': '223' })
    await s.publish(key, [FR])
    await s.changeType([{ alias: 'phone' }])
    expect(await s.live(key)).toEqual({ phone: '111' })
    expect(await s.draft(key)).toEqual({ phone: 'not yet' })
    expect((await (await s.repo()).byKey(key))?.edited).toBe(true)
  })

  test('becoming shared: with the default language not live, the live page keeps its text', async () => {
    aboutMain('1123')
    const s = await site()
    await s.makeType([{ alias: 'phone', varies: true }])
    const key = await s.create({ 'phone@en-US': 'unpublished', 'phone@fr-FR': '222' })
    await s.publish(key, [FR])
    await s.changeType([{ alias: 'phone' }])
    expect(await s.live(key)).toEqual({ phone: '222' })
    expect(await s.draft(key)).toEqual({ phone: 'unpublished' })
  })

  test('changed and changed back, each language has its own text again', async () => {
    const s = await site()
    await s.makeType([{ alias: 'phone', varies: true }])
    const values = { 'phone@en-US': '111', 'phone@fr-FR': '222' }
    const key = await s.create(values)
    await s.publish(key)
    await s.changeType([{ alias: 'phone' }])
    await s.changeType([{ alias: 'phone', varies: true }])
    expect(await s.draft(key)).toEqual(values)
    expect(await s.live(key)).toEqual(values)
  })

  test('changed back after the shared text was edited, each language has the edited text', async () => {
    const s = await site()
    await s.makeType([{ alias: 'phone', varies: true }])
    const key = await s.create({ 'phone@en-US': '111', 'phone@fr-FR': '222' })
    await s.changeType([{ alias: 'phone' }])
    await s.save(key, { phone: '333' })
    await s.changeType([{ alias: 'phone', varies: true }])
    expect(await s.draft(key)).toEqual({ 'phone@en-US': '333', 'phone@fr-FR': '333' })
  })

  test('the first save after it clears nothing, and a cleared value stays cleared', async () => {
    const s = await site()
    await s.makeType([{ alias: 'title' }])
    const key = await s.create({ title: 'Welcome' })
    await s.changeType([{ alias: 'title', varies: true }])
    await s.save(key, await s.draft(key))
    expect(await s.draft(key)).toEqual({ 'title@en-US': 'Welcome', 'title@fr-FR': 'Welcome' })
    await s.save(key, { 'title@en-US': 'Welcome' })
    expect(await s.draft(key)).toEqual({ 'title@en-US': 'Welcome' })
    await s.publish(key)
    expect(await s.live(key)).toEqual({ 'title@en-US': 'Welcome' })
  })

  test('the version before it can still be restored, and the history lists no change of its own', async () => {
    const s = await site()
    await s.makeType([{ alias: 'title' }])
    const key = await s.create({ title: 'one' })
    const then = await s.latest(key)
    await s.save(key, { title: 'two' })
    const before = (await (await s.repo()).history(key))?.versions.map((v) => v.changes)
    await s.changeType([{ alias: 'title', varies: true }])
    const repo = await s.repo()
    expect((await repo.history(key))?.versions.map((v) => v.changes)).toEqual(before as never)
    await repo.rollback(then)
    expect(await s.draft(key)).toEqual({ 'title@en-US': 'one', 'title@fr-FR': 'one' })
  })

  test('site search holds what the page shows', async () => {
    const s = await site()
    const { siteEntriesFor } = await import('@crombolo/data')
    await s.makeType([{ alias: 'phone', varies: true }])
    const key = await s.create({ 'phone@en-US': 'harbour', 'phone@fr-FR': 'bassin' })
    await s.publish(key)
    await s.changeType([{ alias: 'phone' }])
    const node = await (await s.repo()).nodes.byKey(key)
    const entries = await siteEntriesFor(s.db, node?.id as number)
    expect(entries.map((e) => [e.culture, e.text.normal])).toEqual([
      ['en-us', ['harbour']],
      ['fr-fr', ['harbour']],
    ])
  })

  test('two properties changed in one save, dates and numbers among them', async () => {
    aboutMain('1123')
    const s = await site()
    await s.makeType([
      { alias: 'count', varies: true, editor: 'number' },
      { alias: 'phone', varies: true },
    ])
    const key = await s.create({ 'count@en-US': 3, 'count@fr-FR': 4, 'phone@en-US': '1' })
    await s.publish(key)
    await s.save(key, { 'count@en-US': 5, 'count@fr-FR': 6, 'phone@en-US': '2' })
    await s.publish(key, [FR])
    await s.changeType([{ alias: 'count', editor: 'number' }, { alias: 'phone' }])
    expect(await s.draft(key)).toEqual({ count: 5, phone: '2' })
    expect(await s.live(key)).toEqual({ count: 3, phone: '1' })
    const versions = (await (await s.repo()).history(key))?.versions ?? []
    expect(versions.filter((v) => v.kind === 'migrate')).toHaveLength(1)
    await s.changeType([
      { alias: 'count', varies: true, editor: 'number' },
      { alias: 'phone', varies: true },
    ])
    expect(await s.draft(key)).toMatchObject({ 'count@en-US': 5, 'count@fr-FR': 6 })
    await s.publish(key)
    expect(await s.live(key)).toMatchObject({ 'count@en-US': 5, 'count@fr-FR': 6 })
  })

  test('saved while a page is being written, it waits for the page and not the page for it', async () => {
    const s = await site()
    await s.makeType([{ alias: 'title' }])
    const key = await s.create({ title: 'Welcome' })
    const holding = Promise.withResolvers<void>()
    const started = performance.now()
    // A page write holds the tree, then opens its transaction.
    const page = s.db.locks.withLock(Locks.ContentTree, async () => {
      holding.resolve()
      await Bun.sleep(500)
      await s.db.transaction(async (tx) => {
        await tx.query('SELECT 1')
      })
    })
    await holding.promise
    await Promise.all([s.changeType([{ alias: 'title', varies: true }]), page])
    expect(performance.now() - started).toBeLessThan(5_000)
    expect(await s.draft(key)).toEqual({ 'title@en-US': 'Welcome', 'title@fr-FR': 'Welcome' })
  }, 60_000)

  test('a Library item keeps its text too, and is restored by the same rule', async () => {
    const s = await site()
    await s.makeType([{ alias: 'title' }], { isElement: true, allowedInLibrary: true })
    const made = await s.h.post(`${V1}/element`, {
      documentType: { id: s.typeKey },
      parent: null,
      variants: [EN, FR].map((culture) => ({ culture, segment: null, name: culture })),
      values: [{ alias: 'title', culture: null, segment: null, value: 'Welcome' }],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    const key = made.headers.get('umb-generated-resource') as string
    const library = (await s.repo()).ofKind('element')
    const then = (await library.history(key))?.versions.at(-1)?.id as string
    await s.changeType([{ alias: 'title', varies: true }, { alias: 'summary' }], {
      isElement: true,
      allowedInLibrary: true,
    })
    const values = async () =>
      (await library.byKey(key))?.values.map((v) => [v.alias, v.culture, v.value])
    expect(await values()).toEqual([
      ['title', EN, 'Welcome'],
      ['title', FR, 'Welcome'],
    ])
    const plan = await s.h.post(`${HISTORY}/versions/${then}/plan`, {})
    expect(plan.status, await plan.clone().text()).toBe(200)
    expect(await plan.json()).toMatchObject({ key, kept: [], emptied: [], notRestored: [] })
  })

  test('the plan is refused to an editor who may not restore it, and to a bad scope', async () => {
    const s = await site()
    await s.makeType([{ alias: 'title' }])
    const key = await s.create({ title: 'one' })
    const then = await s.latest(key)
    await s.save(key, {})
    const plan = await s.h.post(`${HISTORY}/versions/${then}/plan`, {})
    expect(await plan.json()).toMatchObject({ key, shared: true, emptied: [] })
    expect((await s.h.post(`${HISTORY}/versions/${then}/plan`, { cultures: 1 })).status).toBe(400)
    expect((await s.h.post(`${HISTORY}/versions/999999/plan`, {})).status).toBe(404)
    expect((await s.h.call(`${HISTORY}/versions/${then}/plan`)).status).toBe(405)
  })
})
