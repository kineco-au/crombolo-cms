/**
 * Story 981: an import publishes what its file has live and nothing else. A draft nobody has
 * finished, here or where the file was made, stays a draft.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { closeSites, EN, FR, importingSite, WAYS } from './support/import-ways.ts'

setDefaultTimeout(90_000)
afterEach(closeSites)

/** What an import said of the items it left. */
const said = (result: {
  staged?: { notes?: string[] } | null
  notes?: string[]
  check: { findings: Array<{ message: string }> }
}) =>
  [
    ...(result.staged?.notes ?? result.notes ?? []),
    ...result.check.findings.map((f) => f.message),
  ].join('\n')

for (const type of ['plain', 'quote'] as const)
  describe(`an import and an unfinished draft (${type}, story 981, ${dialectUnderTest})`, () => {
    for (const way of WAYS) {
      test(`a draft of a field the file lacks stays a draft, ${way}`, async () => {
        const s = await importingSite(way)
        const [club, other] = [
          await s.make(type, { name: 'Club', title: 'Live' }),
          await s.make(type, { name: 'Other', title: 'From the file' }),
        ]
        const file = await s.file()
        await s.save(club, { intro: 'Unfinished' })
        await s.save(other, { title: 'Edited' })
        await s.publish(other)
        const result = await s.take(file)
        expect(await s.served(club)).toEqual({ name: 'Club', title: 'Live' })
        expect(await s.draft(club)).toEqual({ name: 'Club', title: 'Live', intro: 'Unfinished' })
        expect(said(result)).toContain('"Club" has a newer draft here')
        expect(said(result)).not.toContain('"Other" has')
        expect(await s.served(other)).toEqual({ name: 'Other', title: 'From the file' })
      })

      test(`nor is it published with a field the file changes, ${way}`, async () => {
        const s = await importingSite(way)
        const [club, other] = [
          await s.make(type, { name: 'Club', title: 'From the file' }),
          await s.make(type, { name: 'Other', title: 'From the file' }),
        ]
        const file = await s.file()
        for (const key of [club, other]) {
          await s.save(key, { title: 'Here' })
          await s.publish(key)
        }
        await s.save(club, { intro: 'Unfinished' })
        const result = await s.take(file)
        expect(await s.served(club)).toEqual({ name: 'Club', title: 'Here' })
        expect((await s.draft(club))?.intro).toBe('Unfinished')
        expect(said(result)).toContain('"Club" has a newer draft here')
        expect((await s.served(other))?.title).toBe('From the file')
      })

      test(`a draft never live here, with more than the file has, stays one, ${way}`, async () => {
        const s = await importingSite(way)
        const club = await s.make(type, { name: 'Club', title: 'Live' })
        const file = await s.file()
        await s.unpublish(club)
        await s.save(club, { intro: 'Unfinished' })
        const result = await s.take(file, {}, true)
        expect(await s.live(club)).toEqual([])
        expect((await s.draft(club))?.intro).toBe('Unfinished')
        expect(said(result)).toContain('"Club" is a draft here')
      })

      test(`the same draft as the file has live is published, ${way}`, async () => {
        const s = await importingSite(way)
        const club = await s.make(type, { name: 'Club', title: 'Live' })
        const file = await s.file()
        await s.unpublish(club)
        await s.take(file)
        expect(await s.served(club)).toEqual({ name: 'Club', title: 'Live' })
      })

      test(`answered with the file's, a draft is replaced and published, ${way}`, async () => {
        const s = await importingSite(way)
        const club = await s.make(type, { name: 'Club', title: 'Live' })
        const file = await s.file()
        await s.save(club, { title: 'Unfinished' })
        await s.take(file)
        expect(await s.served(club)).toEqual({ name: 'Club', title: 'Live' })
        expect(await s.draft(club)).toEqual({ name: 'Club', title: 'Live' })
      })

      test(`from a file of drafts, what was live there is live here, ${way}`, async () => {
        const s = await importingSite(way)
        const club = await s.make(type, { name: 'Club', title: 'Live' })
        await s.save(club, { name: 'Club soon', title: 'Unfinished', intro: 'More' })
        const file = await s.file({ drafts: true })
        await s.save(club, { name: 'Club', title: 'Older', intro: '' })
        await s.publish(club)
        await s.take(file)
        expect(await s.served(club)).toEqual({ name: 'Club', title: 'Live' })
      })
    }

    test('an edit an import keeps is not published by it', async () => {
      const s = await importingSite('straight to Main')
      const club = await s.make(type, { name: 'Club', title: 'Live' })
      const file = await s.file()
      await s.take(file)
      await s.save(club, { title: 'Unfinished' })
      const result = await s.take(file, { resolveAll: undefined })
      expect(await s.served(club)).toEqual({ name: 'Club', title: 'Live' })
      expect(await s.draft(club)).toEqual({ name: 'Club', title: 'Unfinished' })
      expect(result.published).toBe(0)
      expect(said(result)).toContain('"Club" has a newer draft here')
    })

    test('an edit published here since goes on being live', async () => {
      const s = await importingSite('straight to Main')
      const club = await s.make(type, { name: 'Club', title: 'Live', intro: 'One' })
      const first = await s.file()
      await s.save(club, { intro: 'Two' })
      await s.publish(club)
      const second = await s.file()
      await s.take(first)
      await s.save(club, { title: 'Edited' })
      await s.publish(club)
      const result = await s.take(second, { resolveAll: undefined })
      expect(await s.served(club)).toEqual({ name: 'Club', title: 'Edited', intro: 'Two' })
      expect(said(result)).not.toContain('newer draft')
    })

    test('unanswered, a draft in Main is left by a staged import, with what the file has', async () => {
      const s = await importingSite('staged and published')
      const club = await s.make(type, { name: 'Club', title: 'Live' })
      const file = await s.file()
      await s.save(club, { title: 'Unfinished' })
      const result = await s.take(file, { resolveAll: undefined }, true)
      expect(await s.served(club)).toEqual({ name: 'Club', title: 'Live' })
      expect(await s.draft(club)).toEqual({ name: 'Club', title: 'Unfinished' })
      expect(said(result)).toContain('"Club" has a newer draft here')
    })

    for (const how of ['imported', 'as a replace'] as const)
      test(`from a file of drafts, what was live is live and the draft is a draft, ${how}`, async () => {
        const s = await importingSite('straight to Main')
        const options = how === 'imported' ? {} : { replace: 'replace' as const }
        const [club, plain] = [
          await s.make(type, { name: 'Club', title: 'Live' }),
          await s.make(type, { name: 'Plain', title: 'Only a draft' }, { draft: true }),
        ]
        await s.save(club, { name: 'Club soon', title: 'Unfinished', intro: 'More' })
        const file = await s.file({ drafts: true })
        await s.save(club, { name: 'Club', title: 'Older', intro: '' })
        await s.publish(club)
        await s.take(file, options)
        const draft = { name: 'Club soon', title: 'Unfinished', intro: 'More' }
        expect(await s.served(club)).toEqual({ name: 'Club', title: 'Live' })
        expect(await s.draft(club)).toEqual(draft)
        expect(await s.live(plain)).toEqual([])
        // The same file again finds both as they are.
        await s.take(file, options)
        expect(await s.served(club)).toEqual({ name: 'Club', title: 'Live' })
        expect(await s.draft(club)).toEqual(draft)
      })

    test('from a file of drafts, a new item arrives live as it was, with its draft', async () => {
      const from = await importingSite('straight to Main')
      const club = await from.make(type, { name: 'Club', title: 'Live' })
      await from.save(club, { title: 'Unfinished' })
      const file = await from.file({ drafts: true })
      await from.remove(club)
      await from.take(file)
      expect(await from.served(club)).toEqual({ name: 'Club', title: 'Live' })
      expect(await from.draft(club)).toEqual({ name: 'Club', title: 'Unfinished' })
    })
  })

for (const type of ['localised', 'banner'] as const)
  describe(`an import and a draft in one language (${type}, story 981, ${dialectUnderTest})`, () => {
    test('a draft in a language the file has unpublished does not hold up the other', async () => {
      const s = await importingSite('straight to Main')
      const key = await s.make(type, { name: 'Item', title: 'From the file' })
      await s.save(key, { name: 'Objet', title: 'Brouillon' }, FR)
      const file = await s.file()
      await s.save(key, { title: 'Edited' }, EN)
      await s.publish(key, [EN])
      await s.save(key, { title: 'Pas fini' }, FR)
      await s.take(file, { resolutions: { [key]: { [`title@${FR}`]: 'keep-local' } } })
      expect(await s.live(key)).toEqual([EN])
      expect((await s.served(key))?.[`title@${EN}`]).toBe('From the file')
    })

    test('from a file of drafts, one language’s draft stays beside what is live in both', async () => {
      const s = await importingSite('straight to Main')
      const key = await s.make(type, { name: 'Item', title: 'Live' })
      await s.save(key, { name: 'Objet', title: 'En ligne' }, FR)
      await s.publish(key, [EN, FR])
      await s.save(key, { title: 'Pas fini' }, FR)
      const file = await s.file({ drafts: true })
      await s.save(key, { title: 'Older' }, EN)
      await s.publish(key, [EN, FR])
      await s.take(file)
      expect(await s.served(key)).toMatchObject({
        [`title@${EN}`]: 'Live',
        [`title@${FR}`]: 'En ligne',
      })
      expect(await s.draft(key)).toMatchObject({
        [`title@${EN}`]: 'Live',
        [`title@${FR}`]: 'Pas fini',
      })
    })
  })
