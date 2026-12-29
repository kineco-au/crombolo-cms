/** Story 985: a replace leaves the site as its file has it, and its undo as it was. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { siteReplaceCheck } from '@crombolo/cli'
import { asMainWriter } from '@crombolo/data'
import { extractTarball } from '@crombolo/server'
import { type ContentSet, type ImportOptions, importBundle, loadBundle } from '@crombolo/transfer'
import { dialectUnderTest } from './support/db.ts'
import { closeReplaceSites, replaceSite as site, temp } from './support/replace-site.ts'

setDefaultTimeout(60_000)
afterEach(closeReplaceSites)

const writing = <T>(work: () => Promise<T>) =>
  asMainWriter({ goesAhead: true, silent: true, since: new Date() }, work)

describe(`a replace is what its file says (story 985, ${dialectUnderTest})`, () => {
  type Site = Awaited<ReturnType<typeof site>>
  const titled = async (s: Site, key: string) =>
    (await s.of(key).byKey(key))?.values.find((v) => v.alias === 'title')?.value
  const versions = async (s: Site, key: string) => {
    const node = await s.nodes.byKey(key)
    const rows = await s.db.q
      .selectFrom('content_version')
      .select('id')
      .where('node_id', '=', node?.id ?? 0)
      .orderBy('id')
      .execute()
    return rows.map((row) => Number(row.id))
  }

  /** Gives an item a French text, live. */
  const french = (s: Site, key: string) =>
    writing(async () => {
      const now = await s.of(key).byKey(key)
      if (!now) throw new Error('It is gone.')
      await s.of(key).update({
        key,
        contentTypeKey: now.contentTypeKey,
        parentKey: now.parentKey,
        values: [
          ...now.values,
          { alias: 'title', culture: 'fr-FR', segment: null, value: 'Le titre' },
        ],
        variants: ['en-US', 'fr-FR'].map((culture) => ({
          culture,
          segment: null,
          name: `Nom ${culture}`,
        })),
      })
      await s.of(key).publish(key, null)
    })

  for (const mode of ['replace', 'replace-all'] as const)
    for (const [what, kind] of [
      ['a page', 'plain'],
      ['a Library item', 'quote'],
      ['a media folder', 'media'],
    ] as const)
      test(`--${mode}: ${what} moved into something the file lacks keeps its history`, async () => {
        const s = await site()
        const make = (name: string, parent: string | null = null) =>
          kind === 'media' ? s.media(name, parent) : s.make(kind, name, parent)
        const kept = await make('Kept')
        const file = await s.file()
        const since = kind === 'quote' ? await s.folder('Since') : await make('Since')
        await s.move(kept, since)
        if (kind !== 'media') await s.retitle(kept, 'A newer draft')
        const before = { node: (await s.nodes.byKey(kept))?.id, had: await versions(s, kept) }

        const run = await s.replace(file, mode)
        expect(await s.where(kept)).toBeNull()
        expect((await s.nodes.byKey(kept))?.id).toBe(before.node as number)
        expect(await versions(s, kept)).toEqual(expect.arrayContaining(before.had))
        expect(await s.where(since)).toBe(mode === 'replace' ? 'bin' : undefined)
        if (kind !== 'media') {
          expect(await s.live(kept)).toEqual(['whole'])
          expect(await titled(s, kept)).toBe('Kept')
        }

        await s.revert(run)
        // What a replace deletes is gone for good, so it stays where the file put it.
        expect(await s.where(kept)).toBe(mode === 'replace' ? 'Since' : null)
        if (kind === 'media') return
        expect(await s.live(kept)).toEqual(['whole'])
        expect(await titled(s, kept)).toBe('A newer draft')
      })

  test('a page of the file two below what it lacks, beside others that go', async () => {
    const s = await site()
    const top = await s.make('plain', 'Top')
    const kept = await s.make('plain', 'Kept', top)
    const file = await s.file()
    const outer = await s.make('plain', 'Outer')
    const inner = await s.make('plain', 'Inner', outer)
    const other = await s.make('plain', 'Other', inner)
    await s.move(top, inner)
    await s.move(kept, other)
    const run = await s.replace(file)
    expect([await s.where(top), await s.where(kept)]).toEqual([null, 'Top'])
    expect([await s.where(outer), await s.where(other)]).toEqual(['bin', 'bin'])
    await s.revert(run)
    expect([await s.where(outer), await s.where(inner), await s.where(other)]).toEqual([
      null,
      'Outer',
      'Inner',
    ])
    expect([await s.where(top), await s.where(kept)]).toEqual(['Inner', 'Other'])
    for (const key of [outer, inner, other, top, kept]) expect(await s.live(key)).toEqual(['whole'])
  })

  for (const kind of ['media', 'element'] as const)
    test(`${kind} items of one name don’t stop it`, async () => {
      const s = await site()
      const make = () => (kind === 'media' ? s.media('Twin') : s.make('quote', 'Twin'))
      const stays = await make()
      const deleted = await make()
      const file = await s.file()
      await writing(() => s.of(deleted).delete(deleted))
      const goes = await make()
      const { outstanding } = (
        await siteReplaceCheck(s.h.server.config, { bundle: file, replace: 'replace' })
      ).check.check
      expect(outstanding).toEqual([])
      await s.replace(file)
      for (const key of [stays, deleted]) {
        expect(await s.where(key)).toBeNull()
        expect((await s.nodes.byKey(key))?.text).toBe('Twin')
      }
      expect(await s.where(goes)).toBe('bin')
    })

  for (const drafts of [false, true])
    test(`a language the file lacks comes down and is named${drafts ? ', from a file of drafts' : ''}`, async () => {
      const s = await site()
      const home = await s.make('localised', 'Home', null, ['en-US'])
      const banner = await s.make('banner', 'Banner', null, ['en-US'])
      const file = await s.file({ drafts })
      for (const key of [home, banner]) await french(s, key)
      expect(await s.live(home)).toEqual(['en-US', 'fr-FR'])
      const { takesDown } = await s.check(file)
      expect(takesDown.map(({ key, cultures }) => [key, cultures]).sort()).toEqual(
        [home, banner].sort().map((key) => [key, ['fr-FR']]),
      )
      const run = await s.replace(file)
      for (const key of [home, banner]) expect(await s.live(key)).toEqual(['en-US'])
      await s.revert(run)
      for (const key of [home, banner]) {
        expect(await s.live(key)).toEqual(['en-US', 'fr-FR'])
        expect((await s.of(key).byKeyLive(key))?.values).toContainEqual(
          expect.objectContaining({ culture: 'fr-FR', value: 'Le titre' }),
        )
      }
    })

  test('a file of drafts that doesn’t say what was live says so, and takes no language down (836)', async () => {
    const s = await site()
    const home = await s.make('localised', 'Home', null, ['en-US'])
    const dir = temp('unpacked')
    await extractTarball(await s.file({ drafts: true }), dir)
    const set = loadBundle(dir).set as ContentSet
    await french(s, home)
    const { saysLive: _, ...manifest } = set.manifest
    const options = { replace: true, takeDown: true, publish: true, resolveAll: 'take-bundle' }
    const done = await importBundle(s.db, { ...set, manifest }, options as ImportOptions)
    expect(done.runId).toBeDefined()
    expect(await s.live(home)).toEqual(['en-US', 'fr-FR'])
    expect(done.check.findings.map((f) => f.code)).toContain('live-not-said')
  })

  test('a value about to be cleared is not checked for faults', async () => {
    const s = await site()
    const page = await s.make('plain', 'Page')
    const quote = await s.make('quote', 'Quote')
    const file = await s.file()
    const type = (await s.of(quote).byKey(quote))?.contentTypeKey as string
    const keys = [crypto.randomUUID(), crypto.randomUUID()]
    const tooMany = {
      layout: { 'Umbraco.BlockList': keys.map((contentKey) => ({ contentKey })) },
      contentData: keys.map((key) => ({ key, contentTypeKey: type, values: [] })),
      settingsData: [],
      expose: [],
    }
    await writing(async () => {
      const now = await s.of(page).byKey(page)
      if (!now) throw new Error('It is gone.')
      await s.of(page).update({
        key: page,
        contentTypeKey: now.contentTypeKey,
        parentKey: null,
        values: [
          { alias: 'title', culture: null, segment: null, value: 'Another' },
          { alias: 'quotes', culture: null, segment: null, value: tooMany },
        ],
        variants: [{ culture: null, segment: null, name: 'Page' }],
      })
    })
    expect(await s.of(page).storedBlockProblems()).toHaveLength(1)
    await s.replace(file)
    const now = await s.of(page).byKey(page)
    expect(now?.values.filter((v) => v.alias !== 'title' && v.value !== null)).toEqual([])
  })

  for (const mode of ['replace', 'replace-all'] as const)
    test(`--${mode}: folders the file lacks go, and are counted`, async () => {
      const s = await site()
      await s.folder('Kept')
      const kept = await s.folder('Kept too', null, 'blueprint')
      const file = await s.file()
      const outer = await s.folder('Outer')
      const inner = await s.folder('Inner', outer)
      const quote = await s.make('quote', 'Quote', inner)
      const plans = await s.folder('Plans', null, 'blueprint')
      const later = await s.folder('Later', plans, 'blueprint')
      const { leaving } = await s.check(file)
      expect(leaving).toEqual({ element: 1, 'element-folder': 2, 'blueprint-folder': 2 })

      const run = await s.replace(file, mode)
      const gone = mode === 'replace' ? 'bin' : undefined
      for (const key of [outer, inner, quote]) expect(await s.where(key)).toBe(gone)
      for (const key of [plans, later]) expect(await s.where(key)).toBeUndefined()
      expect(await s.where(kept)).toBeNull()
      if (mode === 'replace-all') return
      const parent = await s.nodes.byKey(inner)
      expect((await s.nodes.byKey(quote))?.parentId).toBe(parent?.id as number)

      const undone = await s.revert(run)
      const back = [outer, inner, quote, plans, later]
      const places = async () => Promise.all(back.map((key) => s.where(key)))
      expect(await places()).toEqual([null, 'Outer', 'Inner', null, 'Plans'])
      expect(await s.live(quote)).toEqual(['whole'])
      const again = await s.revert(undone)
      expect(await places()).toEqual(['bin', 'bin', 'bin', undefined, undefined])
      await s.revert(again)
      expect(await places()).toEqual([null, 'Outer', 'Inner', null, 'Plans'])
      expect(await s.live(quote)).toEqual(['whole'])
    })
})
