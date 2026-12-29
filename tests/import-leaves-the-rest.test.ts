/**
 * Story 978: what a file doesn't mention stays as it is, the same whether the file is written
 * straight to Main or staged and published: who may see a page, times, values and languages.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { closeSites, EN, FR, importingSite, WAYS } from './support/import-ways.ts'

setDefaultTimeout(90_000)
afterEach(closeSites)

const HOUR = 60 * 60 * 1000
const later = (hours: number) => new Date(Math.ceil(Date.now() / HOUR) * HOUR + hours * HOUR)
const rule = (page: string) => ({
  loginNode: page,
  errorNode: page,
  memberGroups: ['Gold'],
  memberUserNames: [],
})
const MEDIA_RULE = {
  publicRead: false,
  groups: [{ name: 'Gold', read: true, write: false }],
  newRead: null,
  newWrite: null,
}

for (const way of WAYS)
  describe(`an import changes only what its file holds, ${way} (story 978, ${dialectUnderTest})`, () => {
    test('a page stays for members only, and the rest of the file arrives', async () => {
      const s = await importingSite(way)
      const [login, club] = [
        await s.make('plain', { name: 'Login' }),
        await s.make('plain', { name: 'Club', title: 'From the file' }),
      ]
      const file = await s.file()
      await s.access.put(club, rule(login))
      await s.save(club, { title: 'Edited' })
      await s.publish(club)
      await s.take(file)
      expect(await s.access.ruleOf(club)).toEqual(rule(login))
      expect(await s.served(club)).toEqual({ name: 'Club', title: 'From the file' })
    })

    test('members a file leaves out stay as they are here, and it opens a page to nobody (story 1019)', async () => {
      const s = await importingSite(way)
      const login = await s.make('plain', { name: 'Login' })
      const club = await s.make('plain', { name: 'Club', title: 'From the file' })
      const own = await s.make('plain', { name: 'Own', title: 'From the file' })
      const named = { ...rule(login), memberGroups: [], memberUserNames: ['ada'] }
      for (const key of [club, own]) await s.access.put(key, named)
      const file = await s.packageOf([club, own], ({ access, ...node }) => {
        if (!access) return node
        const { memberUserNames: _, ...rest } = access
        return { ...node, access: rest }
      })
      await s.save(club, { title: 'Edited' })
      await s.publish(club)
      await s.access.put(club, { ...named, memberUserNames: ['bo'] })
      await s.remove(own)
      await s.take(file)
      expect((await s.served(club))?.title).toBe('From the file')
      expect(await s.access.ruleOf(club)).toEqual({ ...named, memberUserNames: ['bo'] })
      // New here, with nobody it can name: still closed.
      expect(await s.access.ruleOf(own)).toEqual({ ...named, memberUserNames: [] })
    })

    for (const type of ['plain', 'quote', 'photo'] as const)
      test(`a field and a time the file lacks stay (${type})`, async () => {
        const s = await importingSite(way)
        const key = await s.make(type, { name: 'Item', title: 'From the file' })
        const file = await s.file()
        await s.save(key, { title: 'Edited', intro: 'Written here' })
        if (type !== 'photo') {
          await s.publish(key)
          await s.schedule(key, later(24))
        }
        await s.take(file)
        expect(await s.draft(key)).toEqual({
          name: 'Item',
          title: 'From the file',
          intro: 'Written here',
        })
        if (type === 'photo') return
        expect(await s.served(key)).toEqual(await s.draft(key))
        expect(await s.times(key)).toEqual([
          { culture: null, publishTime: null, unpublishTime: later(24).toISOString() },
        ])
      })

    for (const type of ['localised', 'banner', 'poster'] as const)
      test(`a language the file lacks stays, live where it was, with its times (${type})`, async () => {
        const s = await importingSite(way)
        const key = await s.make(type, { name: 'Item', title: 'From the file' })
        if (type !== 'poster') await s.schedule(key, later(24), EN)
        const file = await s.file()
        await s.save(key, { name: 'Objet', title: 'En français', intro: 'Ici' }, FR)
        await s.save(key, { title: 'Edited' }, EN)
        if (type !== 'poster') {
          await s.publish(key, [EN, FR])
          await s.schedule(key, later(48), EN)
          await s.schedule(key, later(72), FR)
        }
        await s.take(file)
        const whole = {
          [`name@${EN}`]: 'Item',
          [`title@${EN}`]: 'From the file',
          [`name@${FR}`]: 'Objet',
          [`title@${FR}`]: 'En français',
          [`intro@${FR}`]: 'Ici',
        }
        expect(await s.draft(key)).toEqual(whole)
        if (type === 'poster') return
        expect((await s.live(key)).sort()).toEqual([EN, FR])
        expect(await s.served(key)).toEqual(whole)
        expect((await s.times(key)).map((t) => [t.culture, t.unpublishTime]).sort()).toEqual([
          [EN, later(24).toISOString()],
          [FR, later(72).toISOString()],
        ])
      })

    test('a file that says who may see a page still says it', async () => {
      const s = await importingSite(way)
      const [login, club] = [
        await s.make('plain', { name: 'Login' }),
        await s.make('plain', { name: 'Club' }),
      ]
      await s.access.put(club, rule(login))
      const file = await s.file()
      await s.access.put(club, { ...rule(login), memberGroups: ['Silver'] })
      await s.take(file)
      expect(await s.access.ruleOf(club)).toEqual(rule(login))
    })

    test('a replace leaves each rule its file lacks, and names it in the check and the answer', async () => {
      const s = await importingSite(way)
      const [login, club, photo] = [
        await s.make('plain', { name: 'Login' }),
        await s.make('plain', { name: 'Club' }),
        await s.make('photo', { name: 'Photo' }),
      ]
      const file = await s.file()
      expect((await s.replaceCheck(file)).rulesLeft).toEqual([])
      await s.access.put(club, rule(login))
      await s.mediaAccess.save({ nodeKey: photo, ...MEDIA_RULE })
      const left = [
        { key: club, kind: 'document', name: 'Club' },
        { key: photo, kind: 'media', name: 'Photo' },
      ]
      expect((await s.replaceCheck(file)).rulesLeft).toEqual(left as never)
      await s.save(club, { title: 'Edited' })
      const result = await s.take(file, { replace: 'replace' })
      expect(await s.access.ruleOf(club)).toEqual(rule(login))
      expect((await s.mediaAccess.byNodeKey(photo))?.publicRead).toBe(false)
      expect(await s.draft(club)).toEqual({ name: 'Club' })
      const said = result.staged
        ? (result.staged.notes ?? [])
        : result.check.findings.map((f) => f.message)
      for (const name of ['Club', 'Photo'])
        expect(said.join('\n')).toContain(`"${name}" stays for the people it is for here`)
      if (!result.staged) return
      const again = await s.take(file, { replace: 'replace' }, true)
      expect(again.notes).toHaveLength(2)
    })

    test('a replace takes the times of a language the file has none for', async () => {
      const s = await importingSite(way)
      const key = await s.make('localised', { name: 'Item', title: 'From the file' })
      await s.save(key, { name: 'Objet', title: 'En français' }, FR)
      await s.publish(key, [EN, FR])
      await s.schedule(key, later(24), EN)
      const file = await s.file()
      await s.schedule(key, later(72), FR)
      await s.take(file, { replace: 'replace' })
      expect(await s.times(key)).toEqual([
        { culture: EN, publishTime: null, unpublishTime: later(24).toISOString() },
      ])
    })

    test('a media item whose file says only who made it keeps who may see it', async () => {
      const s = await importingSite(way)
      const photo = await s.make('photo', { name: 'Photo', title: 'From the file' })
      await s.mediaAccess.setCreator(photo, crypto.randomUUID())
      const file = await s.file()
      await s.mediaAccess.save({ nodeKey: photo, ...MEDIA_RULE })
      await s.mediaAccess.setItemAccess(photo, { readPolicy: 'members', writePolicy: 'inherit' })
      await s.save(photo, { title: 'Edited' })
      await s.take(file)
      expect((await s.mediaAccess.byNodeKey(photo))?.publicRead).toBe(false)
      expect((await s.mediaAccess.itemAccess(photo))?.readPolicy).toBe('members')
      expect((await s.draft(photo))?.title).toBe('From the file')
    })
  })
