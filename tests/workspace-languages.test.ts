/**
 * Pages in several languages changed in a workspace and merged (story 628): each language is
 * taken from the side that changed it, conflicts on its own, and goes live or stays down on its
 * own (story 793).
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { previewWorkspaceMerge } from '@crombolo/content'
import { WorkspaceRepository } from '@crombolo/data'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { DA, EN, languageSite } from './support/language-site.ts'

const open: Array<{ close(): Promise<void> }> = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})

const NAMES = { [EN]: 'Home', [DA]: 'Hjem' }
const TITLES = { [EN]: 'Welcome', [DA]: 'Velkommen' }

/** A home page live in both languages, and a workspace. */
async function site() {
  const s = await languageSite({ varies: true })
  open.push(s)
  const home = await s.create(NAMES, TITLES)
  await s.publish(home, [EN, DA])
  await s.hosts(home)
  const spring = await s.workspace()
  const conflicts = async (workspace = spring) =>
    (await previewWorkspaceMerge(s.db, undefined, workspace)).conflicts
  return { ...s, home, spring, conflicts }
}

describe(`languages merged from a workspace (${dialectUnderTest})`, () => {
  test('a language changed there goes live at the merge, and not before', async () => {
    const s = await site()
    await s.spring.docs.update(
      s.input(s.home, { ...NAMES, [DA]: 'Forår' }, { ...TITLES, [DA]: 'Forårstilbud' }),
    )
    await s.spring.docs.publish(s.home, [DA])
    expect(await s.visit(DA)).toEqual(['Hjem', 'Velkommen', 'Footer'])
    expect(await s.merge(s.spring)).toMatchObject({ ok: true })
    expect(await s.live(s.home)).toEqual({
      [`title@${EN}`]: 'Welcome',
      [`title@${DA}`]: 'Forårstilbud',
      footer: 'Footer',
    })
    expect(await s.languages(s.home)).toEqual({
      [EN]: ['Home', 'Published'],
      [DA]: ['Forår', 'Published'],
    })
  })

  test('a change only saved there goes live with the merge', async () => {
    const s = await site()
    await s.spring.docs.update(s.input(s.home, NAMES, { ...TITLES, [DA]: 'Kladde' }))
    expect(await s.merge(s.spring)).toMatchObject({ ok: true })
    expect(await s.live(s.home)).toMatchObject({
      [`title@${EN}`]: 'Welcome',
      [`title@${DA}`]: 'Kladde',
    })
    expect((await s.languages(s.home))[DA]).toEqual(['Hjem', 'Published'])
  })

  test('both languages changed there and one down in Main: the other stays down with its change', async () => {
    const s = await site()
    await s.unpublish(s.home, [DA])
    const spring = await s.workspace('Later')
    await spring.docs.update(s.input(s.home, NAMES, { [EN]: 'Spring', [DA]: 'Forår' }))
    expect(await s.merge(spring)).toMatchObject({ ok: true })
    expect(await s.live(s.home)).toEqual({ [`title@${EN}`]: 'Spring', footer: 'Footer' })
    expect(await s.draft(s.home)).toMatchObject({ [`title@${DA}`]: 'Forår' })
    expect((await s.languages(s.home))[DA]).toEqual(['Hjem', 'Draft'])
  })

  test('a language added there is live with the merge, beside the one there was', async () => {
    const s = await languageSite({ varies: true })
    open.push(s)
    const home = await s.create({ [EN]: 'Home' }, { [EN]: 'Welcome' })
    await s.publish(home, [EN])
    await s.hosts(home)
    const spring = await s.workspace()
    await spring.docs.update(s.input(home, NAMES, TITLES))
    await spring.docs.publish(home, [DA])
    expect(Object.keys(await s.languages(home))).not.toContain(DA)
    expect(await s.merge(spring)).toMatchObject({ ok: true })
    expect(await s.languages(home)).toEqual({
      [EN]: ['Home', 'Published'],
      [DA]: ['Hjem', 'Published'],
    })
  })

  test('a language taken down there is taken down at the merge, and the other stays live', async () => {
    const s = await site()
    await s.spring.docs.unpublish(s.home, [DA])
    expect(await s.visit(DA)).toEqual(['Hjem', 'Velkommen', 'Footer'])
    expect(await s.merge(s.spring)).toMatchObject({ ok: true })
    const states = await s.languages(s.home)
    expect([states[EN]?.[1], states[DA]?.[1]]).toEqual(['Published', 'Draft'])
    expect(await s.live(s.home)).not.toHaveProperty(`title@${DA}`)
  })

  test('a language taken down in the site meanwhile does not come back with a change to the other', async () => {
    const s = await site()
    await s.spring.docs.update(s.input(s.home, NAMES, { ...TITLES, [EN]: 'Spring' }))
    await s.spring.docs.publish(s.home, [EN])
    await s.unpublish(s.home, [DA])
    expect(await s.merge(s.spring)).toMatchObject({ ok: true })
    const states = await s.languages(s.home)
    expect([states[EN]?.[1], states[DA]?.[1]]).toEqual(['Published', 'Draft'])
    expect(await s.live(s.home)).toMatchObject({ [`title@${EN}`]: 'Spring' })
  })

  test('a language published there and taken down in the site meanwhile is accepted by name first', async () => {
    const s = await site()
    await s.spring.docs.update(s.input(s.home, NAMES, { ...TITLES, [DA]: 'Forår' }))
    await s.spring.docs.publish(s.home, [DA])
    await s.unpublish(s.home, [DA])
    const { findings } = await previewWorkspaceMerge(s.db, undefined, s.spring)
    const since = findings.find((f) => f.id.startsWith('unpublished-since:'))
    expect(since?.says).toContain(`unpublished in ${DA} in Main since`)
    expect(await s.merge(s.spring)).toMatchObject({ ok: false })
    expect((await s.languages(s.home))[DA]?.[1]).toBe('Draft')
    expect(
      await s.merge(
        s.spring,
        findings.map((f) => f.id),
      ),
    ).toMatchObject({ ok: true })
    expect(await s.languages(s.home)).toEqual({
      [EN]: ['Home', 'Published'],
      [DA]: ['Hjem', 'Published'],
    })
  })

  test('a value every language shares, changed there, is changed in each', async () => {
    const s = await site()
    await s.spring.docs.update({
      ...s.input(s.home, NAMES, TITLES),
      values: s
        .input(s.home, NAMES, TITLES)
        .values.map((v) => (v.alias === 'footer' ? { ...v, value: 'Spring footer' } : v)),
    })
    await s.spring.docs.publish(s.home, [EN, DA])
    expect(await s.merge(s.spring)).toMatchObject({ ok: true })
    expect(await s.live(s.home)).toMatchObject({
      footer: 'Spring footer',
      [`title@${EN}`]: 'Welcome',
      [`title@${DA}`]: 'Velkommen',
    })
  })

  test('a page made there in two languages is live in both', async () => {
    const s = await site()
    const offers = await s.spring.docs.create(
      s.input(
        crypto.randomUUID(),
        { [EN]: 'Offers', [DA]: 'Tilbud' },
        { [EN]: 'Offers', [DA]: 'Tilbud' },
        s.home,
      ),
    )
    expect(await s.repo().byKey(offers.key)).toBeUndefined()
    expect(await s.merge(s.spring)).toMatchObject({ ok: true })
    expect(await s.languages(offers.key)).toEqual({
      [EN]: ['Offers', 'Published'],
      [DA]: ['Tilbud', 'Published'],
    })
    expect(await s.live(offers.key)).toEqual({
      [`title@${EN}`]: 'Offers',
      [`title@${DA}`]: 'Tilbud',
      footer: 'Footer',
    })
  })

  test('a page copied there has both languages, and merges with them', async () => {
    const s = await site()
    const copy = (await s.spring.docs.copy(s.home, null, { includeDescendants: false })) as string
    expect(await s.merge(s.spring)).toMatchObject({ ok: true })
    const merged = await s.languages(copy)
    expect([merged[EN]?.[1], merged[DA]?.[1]]).toEqual(['Published', 'Published'])
    expect(merged[DA]?.[0]).toStartWith('Hjem')
    expect(await s.draft(copy)).toEqual(await s.draft(s.home))
  })

  test('discarded, both languages are as they were', async () => {
    const s = await site()
    await s.spring.docs.update(
      s.input(s.home, { [EN]: 'Spring', [DA]: 'Forår' }, { [EN]: 'Spring', [DA]: 'Forår' }),
    )
    await s.spring.docs.publish(s.home, [EN, DA])
    await new WorkspaceRepository(s.db).discard(s.spring.id)
    expect(await s.languages(s.home)).toEqual({
      [EN]: ['Home', 'Published'],
      [DA]: ['Hjem', 'Published'],
    })
    expect(await s.draft(s.home)).toMatchObject({ [`title@${DA}`]: 'Velkommen' })
  })
})

describe(`languages both sides changed (${dialectUnderTest})`, () => {
  test('the same language’s text is a conflict, and the other language’s is not', async () => {
    const s = await site()
    await s.spring.docs.update(s.input(s.home, NAMES, { [EN]: 'Spring', [DA]: 'Forår' }))
    await s.save(s.home, NAMES, { ...TITLES, [DA]: 'Hej' })
    expect(await s.conflicts()).toEqual([
      expect.objectContaining({ key: s.home, mine: 'Forår', theirs: 'Hej' }),
    ])
    expect(await s.merge(s.spring)).toMatchObject({ ok: false })
    expect(await s.draft(s.home)).toMatchObject({
      [`title@${EN}`]: 'Welcome',
      [`title@${DA}`]: 'Hej',
    })
  })

  for (const [answer, expected] of [
    ['mine', 'Forår'],
    ['theirs', 'Hej'],
  ] as const)
    test(`answered with ${answer === 'mine' ? 'the workspace’s' : 'the site’s'}, the other language’s change is still merged`, async () => {
      aboutMain('1123')
      const s = await site()
      await s.spring.docs.update(s.input(s.home, NAMES, { [EN]: 'Spring', [DA]: 'Forår' }))
      await s.save(s.home, NAMES, { ...TITLES, [DA]: 'Hej' })
      const field = (await s.conflicts())[0]?.field as string
      await s.spring.docs.rebaseWorkspacePage(s.home, { [field]: answer })
      expect(await s.conflicts()).toEqual([])
      // Main's own draft of the page is asked about first (story 782), in a language it
      // publishes (story 817): taking the site's, Danish is not.
      const { findings } = await previewWorkspaceMerge(s.db, undefined, s.spring)
      expect(findings.map((f) => f.id.split(':')[0])).toEqual(
        answer === 'mine' ? ['publishes-shared-draft'] : [],
      )
      const accepted = findings.map((f) => f.id)
      expect(await s.merge(s.spring, accepted)).toMatchObject({ ok: true })
      expect(await s.draft(s.home)).toMatchObject({
        [`title@${EN}`]: 'Spring',
        [`title@${DA}`]: expected,
      })
    })

  test('the same change made in both is no conflict', async () => {
    const s = await site()
    const same = { ...TITLES, [DA]: 'Hej' }
    await s.spring.docs.update(s.input(s.home, NAMES, same))
    await s.save(s.home, NAMES, same)
    expect(await s.conflicts()).toEqual([])
  })

  test('a language added on both sides is a conflict on its name and its text', async () => {
    const s = await languageSite({ varies: true })
    open.push(s)
    const home = await s.create({ [EN]: 'Home' }, { [EN]: 'Welcome' })
    const spring = await s.workspace()
    await spring.docs.update(
      s.input(home, { [EN]: 'Home', [DA]: 'Forår' }, { [EN]: 'Welcome', [DA]: 'Forår' }),
    )
    await s.save(home, NAMES, TITLES)
    const conflicts = (await previewWorkspaceMerge(s.db, undefined, spring)).conflicts
    expect(conflicts.map((c) => [c.mine, c.theirs]).sort()).toEqual([
      ['Forår', 'Hjem'],
      ['Forår', 'Velkommen'],
    ])
  })

  test('two workspaces, a language each, merged one after the other: both are kept', async () => {
    const s = await site()
    const summer = await s.workspace('Summer')
    await s.spring.docs.update(s.input(s.home, NAMES, { ...TITLES, [EN]: 'Spring' }))
    await s.spring.docs.publish(s.home, [EN])
    await summer.docs.update(
      s.input(s.home, { ...NAMES, [DA]: 'Sommer' }, { ...TITLES, [DA]: 'Sommer' }),
    )
    await summer.docs.publish(s.home, [DA])
    expect(await s.merge(s.spring)).toMatchObject({ ok: true })
    expect(await s.conflicts(summer)).toEqual([])
    expect(await s.merge(summer)).toMatchObject({ ok: true })
    expect(await s.live(s.home)).toMatchObject({
      [`title@${EN}`]: 'Spring',
      [`title@${DA}`]: 'Sommer',
    })
    expect(await s.languages(s.home)).toEqual({
      [EN]: ['Home', 'Published'],
      [DA]: ['Sommer', 'Published'],
    })
  })
})
