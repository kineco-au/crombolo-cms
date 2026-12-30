/**
 * Story 628: a page whose type starts varying by language becomes a page in the default
 * language, live and draft as it was, so adding a language takes nothing off the site.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { previewWorkspaceMerge } from '@crombolo/content'
import { defaultLanguagePagesMigration } from '@crombolo/data'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, V1 } from './support/harness.ts'
import { DA, EN, languageSite } from './support/language-site.ts'

const open: Array<{ close(): Promise<void> }> = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})
async function site(varies = false) {
  const s = await languageSite({ varies })
  open.push(s)
  return s
}

describe(`a type starts varying by language (${dialectUnderTest}, story 628)`, () => {
  test('a live page stays live, with its name and text, and another language beside it', async () => {
    const s = await site()
    const home = await s.create('Home', 'Welcome')
    await s.publish(home)
    await s.hosts(home)
    expect(await s.visit(EN)).toEqual(['Home', 'Welcome', 'Footer'])

    await s.vary(true)
    expect(await s.visit(EN)).toEqual(['Home', 'Welcome', 'Footer'])
    expect(await s.visit(DA)).toBe(404)
    expect(await s.languages(home)).toMatchObject({ [EN]: ['Home', 'Published'] })

    await s.save(home, { [EN]: 'Home', [DA]: 'Hjem' }, { [EN]: 'Welcome', [DA]: 'Velkommen' })
    await s.publish(home, [DA])
    expect(await s.visit(EN)).toEqual(['Home', 'Welcome', 'Footer'])
    expect(await s.visit(DA)).toEqual(['Hjem', 'Velkommen', 'Footer'])
  })

  test('the pages below it keep their addresses', async () => {
    const s = await site()
    const home = await s.create('Home', 'Welcome')
    const about = await s.create('About us', 'About', home)
    const team = await s.create('Team', 'The team', about)
    for (const key of [home, about, team]) await s.publish(key)
    await s.hosts(home)
    await s.vary(true)
    expect(await s.visit(EN, '/about-us')).toEqual(['About us', 'About', 'Footer'])
    expect(await s.visit(EN, '/about-us/team')).toEqual(['Team', 'The team', 'Footer'])
  })

  test('a schema sync keeps a live page live and a draft a draft', async () => {
    aboutMain('1123')
    const s = await site()
    const home = await s.create('Home', 'Welcome')
    const draft = await s.create('Plans', 'Plans')
    await s.publish(home)
    await s.varyByFile(true)
    expect(await s.languages(home)).toMatchObject({ [EN]: ['Home', 'Published'] })
    expect(await s.live(home)).toEqual({ [`title@${EN}`]: 'Welcome', footer: 'Footer' })
    expect(await s.languages(draft)).toMatchObject({ [EN]: ['Plans', 'Draft'] })
    expect(await s.live(draft)).toEqual({})
  })

  test('the type first and then its title: live and draft are kept', async () => {
    aboutMain('1123')
    const s = await site()
    const home = await s.create('Home', 'live')
    const same = await s.create('Same', 'same')
    for (const key of [home, same]) await s.publish(key)
    await s.hosts(home)
    await s.save(home, 'Home', 'draft')
    await s.vary(true, false)
    expect(await s.visit(EN)).toEqual(['Home', 'live', 'Footer'])
    await s.vary(true, true)
    expect(await s.visit(EN)).toEqual(['Home', 'live', 'Footer'])
    expect(await s.live(home)).toEqual({ [`title@${EN}`]: 'live', footer: 'Footer' })
    expect(await s.draft(home)).toEqual({ [`title@${EN}`]: 'draft', footer: 'Footer' })
    expect(await s.live(same)).toEqual({ [`title@${EN}`]: 'same', footer: 'Footer' })
  })

  test('a page renamed since its publish keeps the live name live and the new one a draft', async () => {
    aboutMain('1123')
    const s = await site()
    const home = await s.create('Home', 'Welcome')
    await s.publish(home)
    await s.hosts(home)
    await s.save(home, 'Front page', 'Hello')
    await s.vary(true)
    expect(await s.visit(EN)).toEqual(['Home', 'Welcome', 'Footer'])
    expect(await s.languages(home)).toMatchObject({
      [EN]: ['Front page', 'PublishedPendingChanges'],
    })
    await s.publish(home, [EN])
    expect(await s.visit(EN)).toEqual(['Front page', 'Hello', 'Footer'])
  })

  test('a page never published, or unpublished, stays a draft', async () => {
    aboutMain('1123')
    const s = await site()
    const never = await s.create('Never', 'Never')
    const gone = await s.create('Gone', 'Gone')
    await s.publish(gone)
    await s.unpublish(gone)
    await s.vary(true)
    expect(await s.languages(never)).toMatchObject({ [EN]: ['Never', 'Draft'] })
    expect(await s.languages(gone)).toMatchObject({ [EN]: ['Gone', 'Draft'] })
    expect((await s.repo().loadPublished()).map((p) => p.key)).toEqual([])
  })

  test('a version from before can be restored, and the history lists no change of its own', async () => {
    const s = await site()
    const home = await s.create('Home', 'one')
    await s.publish(home)
    await s.save(home, 'Home', 'two')
    const before = (await s.repo().history(home))?.versions
    await s.vary(true)
    const after = (await s.repo().history(home))?.versions
    expect(after?.map((v) => v.changes)).toEqual(before?.map((v) => v.changes) as never)
    await s.repo().rollback(before?.[0]?.id as string)
    expect(await s.draft(home)).toMatchObject({ [`title@${EN}`]: 'one' })
    expect(await s.languages(home)).toMatchObject({ [EN]: ['Home', 'PublishedPendingChanges'] })
  })

  test('a Library item keeps its name and stays published', async () => {
    const s = await site()
    const library = s.repo().ofKind('element')
    const key = crypto.randomUUID()
    await library.create({
      key,
      contentTypeKey: s.elementKey,
      parentKey: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Open daily' }],
      variants: [{ culture: null, segment: null, name: 'Hours' }],
    })
    await library.publish(key, null)
    await s.vary(true, true, s.elementKey)
    const item = await library.byKey(key)
    expect(item?.variants).toMatchObject([{ culture: EN, name: 'Hours', state: 'Published' }])
    expect(item?.published).toBe(true)
  })
})

describe(`a type that varied before varies again (${dialectUnderTest}, story 628)`, () => {
  async function bilingual() {
    const s = await site(true)
    const home = await s.create(
      { [EN]: 'Home', [DA]: 'Hjem' },
      { [EN]: 'Welcome', [DA]: 'Velkommen' },
    )
    await s.publish(home, [EN, DA])
    await s.hosts(home)
    return { ...s, home }
  }

  test('untouched in between, each language is as it was', async () => {
    const s = await bilingual()
    await s.vary(false)
    expect(await s.visit(EN)).toEqual(['Home', 'Welcome', 'Footer'])
    await s.vary(true)
    expect(await s.languages(s.home)).toEqual({
      [EN]: ['Home', 'Published'],
      [DA]: ['Hjem', 'Published'],
    })
    expect(await s.visit(EN)).toEqual(['Home', 'Welcome', 'Footer'])
    expect(await s.visit(DA)).toEqual(['Hjem', 'Velkommen', 'Footer'])
  })

  test('renamed and published in between, the default language has the new name', async () => {
    aboutMain('1123')
    const s = await bilingual()
    await s.vary(false)
    await s.save(s.home, 'Front page', 'Hello')
    await s.publish(s.home)
    await s.vary(true)
    expect(await s.languages(s.home)).toEqual({
      [EN]: ['Front page', 'Published'],
      // The text it shared since is a change waiting in Danish.
      [DA]: ['Hjem', 'PublishedPendingChanges'],
    })
    expect(await s.visit(EN)).toEqual(['Front page', 'Hello', 'Footer'])
  })

  test('unpublished in between, no language comes back', async () => {
    const s = await bilingual()
    await s.vary(false)
    await s.unpublish(s.home)
    await s.vary(true)
    expect(await s.languages(s.home)).toEqual({ [EN]: ['Home', 'Draft'], [DA]: ['Hjem', 'Draft'] })
    expect(await s.visit(EN)).toBe(404)
    expect(await s.visit(DA)).toBe(404)
  })

  test('live in the other language only, the default one is not put live', async () => {
    aboutMain('1123')
    const s = await site(true)
    const home = await s.create({ [EN]: 'Home', [DA]: 'Hjem' }, { [EN]: 'Hi', [DA]: 'Hej' })
    await s.publish(home, [DA])
    await s.vary(false)
    await s.vary(true)
    expect(await s.languages(home)).toEqual({
      [EN]: ['Home', 'Draft'],
      [DA]: ['Hjem', 'PublishedPendingChanges'],
    })
  })
})

describe(`a workspace as its pages start varying (${dialectUnderTest}, story 628)`, () => {
  test('a page changed and one made there keep their names and state, and merge', async () => {
    const s = await site()
    const home = await s.create('Home', 'Welcome')
    await s.publish(home)
    await s.hosts(home)
    const spring = await s.workspace()
    await spring.docs.update(s.input(home, 'Spring', 'Sale'))
    await spring.docs.publish(home, null)
    const made = await spring.docs.create(s.input(crypto.randomUUID(), 'Offers', 'Offers', home))

    await s.vary(true)
    const there = async (key: string) =>
      (await spring.docs.byKey(key))?.variants.map((v) => [v.culture, v.name, v.state])
    expect(await there(home)).toEqual([[EN, 'Spring', 'Published']])
    expect(await there(made.key)).toEqual([[EN, 'Offers', 'Draft']])
    expect(await s.visit(EN)).toEqual(['Home', 'Welcome', 'Footer'])

    expect((await previewWorkspaceMerge(s.db, undefined, spring)).conflicts).toEqual([])
    expect(await s.merge(spring)).toMatchObject({ ok: true })
    expect(await s.languages(home)).toEqual({ [EN]: ['Spring', 'Published'] })
    expect(await s.languages(made.key)).toEqual({ [EN]: ['Offers', 'Published'] })
  })
})

describe(`a workspace opened on a page that started varying (${dialectUnderTest}, story 929)`, () => {
  /** Live in English and Danish, its title once shared, and opened in a workspace. */
  async function translated() {
    const s = await site()
    const home = await s.create('Home', 'Welcome')
    await s.publish(home)
    await s.vary(true)
    const names = { [EN]: 'Home', [DA]: 'Hjem' }
    await s.save(home, names, { [EN]: 'Welcome', [DA]: 'Velkommen' })
    await s.publish(home, [EN, DA])
    const spring = await s.workspace()
    const titles = async () =>
      Object.fromEntries(
        ((await spring.docs.byKey(home))?.values ?? [])
          .filter((v) => v.alias === 'title')
          .map((v) => [v.culture, v.value]),
      )
    /** The footer alone changed there. */
    const below = async () => {
      const input = s.input(home, names, { [EN]: 'Welcome', [DA]: 'Velkommen' })
      await spring.docs.update({
        ...input,
        values: input.values.map((v) => (v.alias === 'footer' ? { ...v, value: 'Below' } : v)),
      })
    }
    return { s, home, names, spring, titles, below }
  }

  test('one language changed there keeps the other', async () => {
    const { s, home, names, spring, titles } = await translated()
    await spring.docs.update(s.input(home, names, { [EN]: 'Welcome', [DA]: 'Goddag' }))
    expect(await titles()).toEqual({ [EN]: 'Welcome', [DA]: 'Goddag' })
    expect(await s.merge(spring)).toMatchObject({ ok: true })
    expect(await s.live(home)).toEqual({
      [`title@${EN}`]: 'Welcome',
      [`title@${DA}`]: 'Goddag',
      footer: 'Footer',
    })
  })

  test('another field changed there keeps both', async () => {
    const { s, home, spring, titles, below } = await translated()
    await below()
    expect(await titles()).toEqual({ [EN]: 'Welcome', [DA]: 'Velkommen' })
    expect(await s.merge(spring)).toMatchObject({ ok: true })
    expect(await s.live(home)).toEqual({
      [`title@${EN}`]: 'Welcome',
      [`title@${DA}`]: 'Velkommen',
      footer: 'Below',
    })
  })

  test('one language emptied there empties that one alone', async () => {
    const { s, home, names, spring, titles } = await translated()
    await spring.docs.update(s.input(home, names, { [EN]: 'Welcome' }))
    expect((await titles())[EN]).toBe('Welcome')
    expect((await titles())[DA] ?? null).toBeNull()
    expect(await s.merge(spring)).toMatchObject({ ok: true })
    expect(await s.live(home)).toEqual({ [`title@${EN}`]: 'Welcome', footer: 'Footer' })
  })

  test('its title shared again since, another field changed there keeps it', async () => {
    const { s, home, names } = await translated()
    await s.vary(true, false)
    expect(await s.live(home)).toEqual({ title: 'Welcome', footer: 'Footer' })
    const summer = await s.workspace('Summer')
    const input = s.input(home, names, 'Welcome')
    await summer.docs.update({
      ...input,
      values: input.values.map((v) => (v.alias === 'footer' ? { ...v, value: 'Below' } : v)),
    })
    expect(await s.merge(summer)).toMatchObject({ ok: true })
    expect(await s.live(home)).toEqual({ title: 'Welcome', footer: 'Below' })
  })

  test('one an earlier release wrote, its old shared title marked emptied, keeps both', async () => {
    const { s, spring, titles, below } = await translated()
    await below()
    const main = await s.db.q
      .selectFrom('property_value')
      .selectAll()
      .where('varchar_value', '=', 'Welcome')
      .where('language_id', 'is', null)
      .executeTakeFirstOrThrow()
    const { event_id } = await s.db.q
      .selectFrom('property_value')
      .select('event_id')
      .where('varchar_value', '=', 'Below')
      .executeTakeFirstOrThrow()
    const own = await s.db.q
      .selectFrom('property_value')
      .select('id')
      .where('property_type_id', '=', main.property_type_id)
      .where('workspace_id', 'is not', null)
      .execute()
    if (own.length === 0) {
      const { id: _, ...row } = main
      await s.db.q
        .insertInto('property_value')
        .values({
          ...row,
          event_id,
          varchar_value: null,
          sortable_value: null,
          workspace_id: spring.id,
        } as never)
        .execute()
    }
    expect(await titles()).toEqual({ [EN]: 'Welcome', [DA]: 'Velkommen' })
  })
})

test(`a type varying only in a workspace, and Danish added there: English is still live once merged (${dialectUnderTest})`, async () => {
  const s = await languageSite({ varies: false, workspaces: true })
  open.push(s)
  const home = await s.create('Home', 'Welcome')
  await s.publish(home)
  await s.hosts(home)
  const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
  const made = await s.h.post(WORKSPACES, { name: 'Danish' })
  const { key } = (await made.json()) as { key: string }
  const there = async (method: string, path: string, body?: unknown) => {
    const response = await s.h.call(`${V1}${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'crombolo-workspace': key },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    expect(response.status, await response.clone().text()).toBe(200)
    return response
  }
  const type = (await (await there('GET', `/document-type/${s.typeKey}`)).json()) as {
    properties: Array<{ alias: string }>
  }
  await there('PUT', `/document-type/${s.typeKey}`, {
    ...type,
    variesByCulture: true,
    properties: type.properties.map((p) =>
      p.alias === 'title' ? { ...p, variesByCulture: true } : p,
    ),
  })
  await there('PUT', `/document/${home}`, {
    variants: [
      { culture: EN, segment: null, name: 'Home' },
      { culture: DA, segment: null, name: 'Hjem' },
    ],
    values: [
      { alias: 'title', culture: EN, segment: null, value: 'Welcome' },
      { alias: 'title', culture: DA, segment: null, value: 'Velkommen' },
      { alias: 'footer', culture: null, segment: null, value: 'Footer' },
    ],
  })
  const seen = (await (await there('GET', `/document/${home}`)).json()) as {
    variants: Array<{ culture: string; name: string; state: string }>
  }
  expect(seen.variants.map((v) => [v.culture, v.name])).toEqual([
    [EN, 'Home'],
    [DA, 'Hjem'],
  ])
  expect(await s.visit(EN)).toEqual(['Home', 'Welcome', 'Footer'])

  expect(await s.visit(DA)).toEqual(['Home', 'Welcome', 'Footer'])
  expect(await s.languages(home)).toEqual({ all: ['Home', 'Published'] })

  const merged = await s.h.post(`${WORKSPACES}/${key}/publish`, {})
  expect(merged.status, await merged.clone().text()).toBe(200)
  expect(await s.languages(home)).toEqual({
    [EN]: ['Home', 'Published'],
    [DA]: ['Hjem', 'Published'],
  })
  expect(await s.visit(EN)).toEqual(['Home', 'Welcome', 'Footer'])
  expect(await s.visit(DA)).toEqual(['Hjem', 'Velkommen', 'Footer'])
})

describe(`migration 130 (${dialectUnderTest}, story 628)`, () => {
  /** A page as a type change before this story left it: named in no language, live in none. */
  async function caught() {
    const s = await site()
    const home = await s.create('Home', 'Welcome')
    const note = await s.create('Note', 'Not yet')
    await s.publish(home)
    await s.hosts(home)
    await s.vary(true)
    for (const table of [
      'document_culture_variation',
      'content_version_culture_variation',
      'content_version_language',
    ] as const)
      await s.db.q.deleteFrom(table).execute()
    return { ...s, home, note }
  }

  test('a page in no language is given the default one, live where it was', async () => {
    aboutMain('1123')
    const s = await caught()
    await defaultLanguagePagesMigration.up(s.db)
    expect(await s.languages(s.home)).toMatchObject({ [EN]: ['Home', 'Published'] })
    expect(await s.languages(s.note)).toMatchObject({ [EN]: ['Note', 'Draft'] })
    expect(await s.live(s.home)).toEqual({ [`title@${EN}`]: 'Welcome', footer: 'Footer' })
  })

  test('a page that lost the default language to another gets its name back as a draft', async () => {
    const s = await caught()
    await s.repo().update(s.input(s.home, { [DA]: 'Hjem' }, { [EN]: 'Welcome', [DA]: 'Velkommen' }))
    await s.repo().publish(s.home, [DA])
    await defaultLanguagePagesMigration.up(s.db)
    expect(await s.languages(s.home)).toEqual({
      [EN]: ['Home', 'Draft'],
      [DA]: ['Hjem', 'Published'],
    })
  })

  test('a page written in another language alone is left alone, and running it again adds nothing', async () => {
    const s = await site(true)
    const danish = await s.create({ [DA]: 'Dansk' }, { [DA]: 'Kun dansk' })
    await s.publish(danish, [DA])
    const count = async () =>
      (await s.db.q.selectFrom('document_culture_variation').select('id').execute()).length
    const before = await count()
    await defaultLanguagePagesMigration.up(s.db)
    await defaultLanguagePagesMigration.up(s.db)
    expect(await count()).toBe(before)
    expect((await s.languages(danish))[DA]).toEqual(['Dansk', 'Published'])
  })
})
