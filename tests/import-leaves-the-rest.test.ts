/**
 * Story 978: what a file doesn't mention stays as it is, the same whether the file is written
 * straight to Main or staged and published: who may see a page, times, values and languages.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { revertRun } from '@crombolo/transfer'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { closeSites, EN, FR, importingSite, WAYS } from './support/import-ways.ts'

setDefaultTimeout(90_000)
afterEach(closeSites)

const HOUR = 60 * 60 * 1000
const _later = (hours: number) => new Date(Math.ceil(Date.now() / HOUR) * HOUR + hours * HOUR)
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

    /** Puts back what an import did: its run, or the change its workspace was published as. */
    const undone = async (
      s: Awaited<ReturnType<typeof importingSite>>,
      { runId, staged }: Awaited<ReturnType<typeof s.take>>,
    ) => {
      const change = staged?.publishedToMain?.changeId
      if (change) {
        const answer = await s.h.post(`${BACKOFFICE}/crombolo/api/changes/${change}/revert`, {})
        expect(answer.status, await answer.clone().text()).toBe(200)
        return
      }
      const { check } = await revertRun(s.db, runId as string)
      expect(check.outstanding).toEqual([])
    }

    test('a blueprint’s rule is taken, and an undo puts back the one it had (story 1137)', async () => {
      const s = await importingSite(way)
      const login = await s.make('plain', { name: 'Login' })
      const club = await s.make('plain', { name: 'Club' })
      const wide = { ...rule(login), memberGroups: ['Gold', 'Silver'] }
      await s.access.put(club, wide)
      const blueprint = await s.blueprintOf(club)
      expect(await s.access.ruleOf(blueprint)).toEqual(wide)
      const file = await s.packageOf([blueprint])
      await s.access.put(blueprint, rule(login))
      const taken = await s.take(file)
      expect(await s.access.ruleOf(blueprint)).toEqual(wide)
      await undone(s, taken)
      expect(await s.access.ruleOf(blueprint)).toEqual(rule(login))
    })

    test('members a file leaves out stay on a blueprint too (story 1137)', async () => {
      const s = await importingSite(way)
      const login = await s.make('plain', { name: 'Login' })
      const club = await s.make('plain', { name: 'Club' })
      const named = { ...rule(login), memberUserNames: ['ada'] }
      await s.access.put(club, { ...named, memberGroups: ['Gold', 'Silver'] })
      const blueprint = await s.blueprintOf(club)
      const file = await s.packageOf([blueprint], ({ access, ...node }) => {
        if (!access) return node
        const { memberUserNames: _, ...rest } = access
        return { ...node, access: rest }
      })
      await s.access.put(blueprint, named)
      await s.take(file)
      expect(await s.access.ruleOf(blueprint)).toEqual({
        ...named,
        memberGroups: ['Gold', 'Silver'],
      })
    })

    if (way === 'straight to Main')
      test('an undo is refused where the blueprint’s sign-in page has been deleted since (story 1137)', async () => {
        const s = await importingSite(way)
        const [login, other, club] = [
          await s.make('plain', { name: 'Login' }),
          await s.make('plain', { name: 'Other' }),
          await s.make('plain', { name: 'Club' }),
        ]
        await s.access.put(club, rule(other))
        const blueprint = await s.blueprintOf(club)
        const file = await s.packageOf([blueprint])
        await s.access.put(blueprint, rule(login))
        const { runId } = await s.take(file)
        await s.remove(login)
        const { check } = await revertRun(s.db, runId as string)
        expect(check.outstanding.map(({ code }) => code)).toEqual(['access-page-gone'])
        expect(await s.access.ruleOf(blueprint)).toEqual(rule(other))
      })

    if (way === 'straight to Main')
      test('an undo takes away a blueprint and the sign-in page it came with (story 1137)', async () => {
        const s = await importingSite(way)
        const [login, club] = [
          await s.make('plain', { name: 'Login' }),
          await s.make('plain', { name: 'Club' }),
        ]
        await s.access.put(club, rule(login))
        const blueprint = await s.blueprintOf(club)
        const file = await s.packageOf([login, blueprint])
        await s.access.put(club, null)
        await s.removeBlueprint(blueprint)
        await s.remove(login)
        const taken = await s.take(file)
        expect(await s.access.ruleOf(blueprint)).toEqual(rule(login))
        await undone(s, taken)
        expect(await s.access.ruleOf(blueprint)).toBeNull()
        expect(await s.served(login)).toBeNull()
      })

    for (const replace of [false, true])
      test(`who may see media arrives with it${replace ? ', replacing the site' : ''}, and an undo puts back what it had (story 1222)`, async () => {
        const s = await importingSite(way)
        const [album, photo, plain] = [
          await s.make('album', { name: 'Album' }),
          await s.make('photo', { name: 'Photo', title: 'From the file' }),
          await s.make('photo', { name: 'Plain' }),
        ]
        await s.mediaAccess.save({ nodeKey: album, ...MEDIA_RULE })
        await s.mediaAccess.setItemAccess(photo, { readPolicy: 'members', writePolicy: 'groups' })
        const file = await s.file()
        await s.remove(photo)
        await s.mediaAccess.save({
          nodeKey: album,
          ...MEDIA_RULE,
          groups: [{ name: 'Silver', read: true, write: true }],
        })
        await s.mediaAccess.save({ nodeKey: plain, ...MEDIA_RULE })
        const seen = async () => ({
          album: (await s.mediaAccess.byNodeKey(album))?.groups,
          photo: await s.mediaAccess.itemAccess(photo),
          plain: (await s.mediaAccess.byNodeKey(plain))?.publicRead,
        })
        const taken = await s.take(file, replace ? { replace: 'replace' } : {})
        expect(taken.staged?.notStaged ?? []).toEqual([])
        expect(await seen()).toMatchObject({
          album: MEDIA_RULE.groups,
          photo: { readPolicy: 'members', writePolicy: 'groups' },
          plain: false,
        })
        await undone(s, taken)
        expect(await seen()).toMatchObject({
          album: [{ name: 'Silver', read: true, write: true }],
          plain: false,
        })
      })

    for (const type of ['plain', 'quote', 'photo'] as const)
      test(`a field the file lacks stays (${type})`, async () => {
        const s = await importingSite(way)
        const key = await s.make(type, { name: 'Item', title: 'From the file' })
        const file = await s.file()
        await s.save(key, { title: 'Edited', intro: 'Written here' })
        if (type !== 'photo') await s.publish(key)
        await s.take(file)
        expect(await s.draft(key)).toEqual({
          name: 'Item',
          title: 'From the file',
          intro: 'Written here',
        })
        if (type === 'photo') return
        expect(await s.served(key)).toEqual(await s.draft(key))
      })

    for (const type of ['localised', 'banner', 'poster'] as const)
      test(`a language the file lacks stays, live where it was (${type})`, async () => {
        const s = await importingSite(way)
        const key = await s.make(type, { name: 'Item', title: 'From the file' })
        const file = await s.file()
        await s.save(key, { name: 'Objet', title: 'En français', intro: 'Ici' }, FR)
        await s.save(key, { title: 'Edited' }, EN)
        if (type !== 'poster') await s.publish(key, [EN, FR])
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
