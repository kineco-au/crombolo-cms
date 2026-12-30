/**
 * Pages in several languages, beyond `variants.test.ts` (story 628): one language changed,
 * published, taken down, copied, restored or merged, and the other left as it was.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { previewWorkspaceMerge } from '@crombolo/content'
import { entriesFor } from '@crombolo/data'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { DA, EN, languageSite } from './support/language-site.ts'

const open: Array<{ close(): Promise<void> }> = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})

/** A home page live in both languages, each on its hostname. */
async function bilingual() {
  const s = await languageSite({ varies: true })
  open.push(s)
  const home = await s.create(
    { [EN]: 'Home', [DA]: 'Hjem' },
    { [EN]: 'Welcome', [DA]: 'Velkommen' },
  )
  await s.publish(home, [EN, DA])
  await s.hosts(home)
  return { ...s, home }
}

describe(`publishing one language (${dialectUnderTest})`, () => {
  test('a change in both, published in one, is live in that one', async () => {
    aboutMain('1123')
    const s = await bilingual()
    await s.save(s.home, { [EN]: 'Start', [DA]: 'Forside' }, { [EN]: 'Hello', [DA]: 'Hej' })
    await s.publish(s.home, [DA])
    expect(await s.visit(EN)).toEqual(['Home', 'Welcome', 'Footer'])
    expect(await s.visit(DA)).toEqual(['Forside', 'Hej', 'Footer'])
    expect(await s.languages(s.home)).toEqual({
      [EN]: ['Start', 'PublishedPendingChanges'],
      [DA]: ['Forside', 'Published'],
    })
  })

  test('a value every language shares goes live with the first one published', async () => {
    aboutMain('1123')
    const s = await bilingual()
    await s.save(
      s.home,
      { [EN]: 'Home', [DA]: 'Hjem' },
      { [EN]: 'Welcome', [DA]: 'Velkommen' },
      'New footer',
    )
    expect(await s.visit(DA)).toEqual(['Hjem', 'Velkommen', 'Footer'])
    await s.publish(s.home, [EN])
    expect(await s.visit(EN)).toEqual(['Home', 'Welcome', 'New footer'])
    expect(await s.visit(DA)).toEqual(['Hjem', 'Velkommen', 'New footer'])
  })

  test('taken down in one, it stays live in the other, and comes back as it was', async () => {
    const s = await bilingual()
    await s.unpublish(s.home, [DA])
    expect(await s.visit(EN)).toEqual(['Home', 'Welcome', 'Footer'])
    expect(await s.visit(DA)).toBe(404)
    await s.publish(s.home, [DA])
    expect(await s.visit(DA)).toEqual(['Hjem', 'Velkommen', 'Footer'])
  })

  test('taken down in every language, the page is not published', async () => {
    const s = await bilingual()
    await s.unpublish(s.home, [EN])
    await s.unpublish(s.home, [DA])
    expect((await s.repo().byKey(s.home))?.published).toBe(false)
    expect(await s.visit(EN)).toBe(404)
  })

  test('a language added to a live page later is a draft until it is published', async () => {
    aboutMain('1123')
    const s = await languageSite({ varies: true })
    open.push(s)
    const home = await s.create({ [EN]: 'Home' }, { [EN]: 'Welcome' })
    await s.publish(home, [EN])
    await s.hosts(home)
    await s.save(home, { [EN]: 'Home', [DA]: 'Hjem' }, { [EN]: 'Welcome', [DA]: 'Velkommen' })
    expect((await s.languages(home))[DA]).toEqual(['Hjem', 'Draft'])
    expect(await s.visit(DA)).toBe(404)
    await s.publish(home, [DA])
    expect(await s.visit(DA)).toEqual(['Hjem', 'Velkommen', 'Footer'])
    expect(await s.visit(EN)).toEqual(['Home', 'Welcome', 'Footer'])
  })
})

describe(`addresses in each language (${dialectUnderTest})`, () => {
  async function withAbout() {
    const s = await bilingual()
    const about = await s.create(
      { [EN]: 'About us', [DA]: 'Om os' },
      { [EN]: 'About', [DA]: 'Om' },
      s.home,
    )
    await s.publish(about, [EN, DA])
    return { ...s, about }
  }

  test('each language has its own, and not the other’s', async () => {
    const s = await withAbout()
    expect(await s.visit(EN, '/about-us')).toEqual(['About us', 'About', 'Footer'])
    expect(await s.visit(DA, '/om-os')).toEqual(['Om os', 'Om', 'Footer'])
    expect(await s.visit(DA, '/about-us')).toBe(404)
  })

  test('renamed in one, its address changes once published, and the other’s stays', async () => {
    aboutMain('1123')
    const s = await withAbout()
    await s.save(s.about, { [EN]: 'Our story', [DA]: 'Om os' }, { [EN]: 'About', [DA]: 'Om' })
    expect(await s.visit(EN, '/about-us')).toEqual(['About us', 'About', 'Footer'])
    await s.publish(s.about, [EN])
    expect(await s.visit(EN, '/our-story')).toEqual(['Our story', 'About', 'Footer'])
    expect(await s.visit(DA, '/om-os')).toEqual(['Om os', 'Om', 'Footer'])
  })

  test('search has each language’s own name and text, and none of the other’s', async () => {
    const s = await bilingual()
    await s.save(s.home, { [EN]: 'Home', [DA]: 'Forside' }, { [EN]: 'Welcome', [DA]: 'Hej' })
    const { id } = await s.db.q
      .selectFrom('node')
      .select('id')
      .where('unique_id', '=', s.home)
      .executeTakeFirstOrThrow()
    const found = Object.fromEntries(
      (await entriesFor(s.db, Number(id))).map((e) => [e.culture, JSON.stringify(e.fields)]),
    )
    expect(Object.keys(found).sort()).toEqual(['da-dk', 'en-us'])
    for (const [culture, own, other] of [
      ['da-dk', ['Forside', 'Hej'], ['Home', 'Welcome']],
      ['en-us', ['Home', 'Welcome'], ['Forside', 'Hej']],
    ] as const) {
      for (const word of [...own, 'Footer']) expect(found[culture]).toContain(word)
      for (const word of other) expect(found[culture]).not.toContain(word)
    }
  })

  test('a page below one taken down in a language is not reached in it', async () => {
    const s = await withAbout()
    await s.unpublish(s.home, [DA])
    expect(await s.visit(DA, '/om-os')).toBe(404)
    expect(await s.visit(EN, '/about-us')).toEqual(['About us', 'About', 'Footer'])
  })
})

describe(`a page in two languages as a whole (${dialectUnderTest})`, () => {
  test('a copy has both languages, as drafts', async () => {
    const s = await bilingual()
    const copy = (await s.repo().copy(s.home, null, { includeDescendants: false })) as string
    expect(Object.values(await s.languages(copy)).map(([, state]) => state)).toEqual([
      'Draft',
      'Draft',
    ])
    expect((await s.languages(copy))[DA]?.[0]).toStartWith('Hjem')
    expect(await s.draft(copy)).toEqual(await s.draft(s.home))
  })

  test('one language restored leaves the other’s text and name', async () => {
    const s = await bilingual()
    const then = (await s.repo().history(s.home))?.versions[0]?.id as string
    await s.save(s.home, { [EN]: 'Start', [DA]: 'Forside' }, { [EN]: 'Hello', [DA]: 'Hej' })
    await s.repo().rollback(then, { scope: { cultures: [DA] } })
    expect(await s.draft(s.home)).toMatchObject({
      [`title@${EN}`]: 'Hello',
      [`title@${DA}`]: 'Velkommen',
    })
    const names = await s.languages(s.home)
    expect([names[EN]?.[0], names[DA]?.[0]]).toEqual(['Start', 'Hjem'])
  })

  test('deleted and put back, it has both languages and is live in neither', async () => {
    const s = await bilingual()
    const moved = await s.h.put(`${V1}/document/${s.home}/move-to-recycle-bin`, {})
    expect(moved.status).toBe(200)
    expect(await s.visit(DA)).toBe(404)
    const back = await s.h.put(`${V1}/recycle-bin/document/${s.home}/restore`, { target: null })
    expect(back.status).toBe(200)
    expect(await s.languages(s.home)).toMatchObject({
      [EN]: ['Home', expect.any(String)],
      [DA]: ['Hjem', expect.any(String)],
    })
    expect(await s.draft(s.home)).toMatchObject({
      [`title@${EN}`]: 'Welcome',
      [`title@${DA}`]: 'Velkommen',
    })
  })

  test('one language changed in a workspace and the other in the site: both are kept at the merge', async () => {
    const s = await bilingual()
    const spring = await s.workspace()
    await spring.docs.update(
      s.input(s.home, { [EN]: 'Home', [DA]: 'Forår' }, { [EN]: 'Welcome', [DA]: 'Forårstilbud' }),
    )
    await spring.docs.publish(s.home, [DA])
    await s.save(s.home, { [EN]: 'Start', [DA]: 'Hjem' }, { [EN]: 'Hello', [DA]: 'Velkommen' })
    await s.publish(s.home, [EN])
    expect(await s.visit(DA)).toEqual(['Hjem', 'Velkommen', 'Footer'])

    expect((await previewWorkspaceMerge(s.db, undefined, spring)).conflicts).toEqual([])
    expect(await s.merge(spring)).toMatchObject({ ok: true })
    expect(await s.languages(s.home)).toEqual({
      [EN]: ['Start', 'Published'],
      [DA]: ['Forår', 'Published'],
    })
    expect(await s.live(s.home)).toMatchObject({
      [`title@${EN}`]: 'Hello',
      [`title@${DA}`]: 'Forårstilbud',
    })
  })
})
