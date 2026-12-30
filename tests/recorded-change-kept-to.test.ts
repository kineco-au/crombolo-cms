/**
 * Story 908: a recorded change, and the page edits since a time, are given only to who may open
 * all of it, and a conflict's id says nothing of a value somebody is not given. What one says it changed is what its reader may open.
 */
import { describe, expect, test } from 'bun:test'
import {
  DocumentPermissions as D,
  ElementPermissions as E,
  MediaPermissions as M,
  RemotePermissions,
} from '@crombolo/core'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, V1 } from './support/harness.ts'
import { remoteAs } from './support/remote-as.ts'
import {
  closeSites,
  KINDS,
  type Kind,
  WORKSPACES,
  workspaceSite,
} from './support/workspace-site.ts'

closeSites()

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`
const RELEASES = `${BACKOFFICE}/crombolo/api/releases`
const PULLS = {
  fallbackPermissions: [
    ...Object.values(D),
    ...Object.values(E),
    ...Object.values(M),
    RemotePermissions.Pull,
  ],
}
type Site = Awaited<ReturnType<typeof workspaceSite>>
type Remote = Awaited<ReturnType<typeof remoteAs>>

const publish = async (s: Site, workspace: string, accept: string[] = []) => {
  const done = await s.send(s.h, 'POST', `${WORKSPACES}/${workspace}/publish`, { accept })
  expect(done.status, await done.clone().text()).toBe(200)
}

/** The site's latest change, by its id. */
const latest = async (all: Remote) =>
  ((await (await all('changes')).json()) as { items: Array<{ id: string }> }).items[0]?.id as string

const refusedNaming = async (answer: Response, ...names: string[]) => {
  expect(answer.status).toBe(403)
  expect(answer.headers.get('content-type')).not.toContain('gzip')
  const said = (await answer.json()) as { detail: string }
  for (const name of names) expect(said.detail).toContain(`"${name}"`)
  return said
}

const given = async (answer: Response) =>
  expect(answer.status, answer.ok ? '' : await answer.clone().text()).toBe(200)

/** Someone who starts inside a folder, someone who may open everything, and an administrator. */
async function people(s: Site, kind: Kind, inside: string) {
  return {
    member: await remoteAs(
      await s.person('limited', [], { ...s.startingAt(kind, inside), ...PULLS }),
    ),
    everyone: await remoteAs(await s.person('everywhere', [], PULLS)),
    admin: await remoteAs(s.h),
  }
}

describe(`a recorded change taken from a site (${dialectUnderTest})`, () => {
  for (const kind of KINDS)
    test(`${kind}: whole, by who may open all of it`, async () => {
      const s = await workspaceSite()
      const inside = await s.folder(kind, 'Inside')
      const outside = await s.folder(kind, 'Outside')
      const { member, everyone, admin } = await people(s, kind, inside)
      const own = await s.workspace('Own')
      await s.make(kind, 'Mine', inside, own)
      await publish(s, own)
      const mine = await latest(admin)
      await given(await member(`changes/${mine}/bundle`))

      const both = await s.workspace('Both')
      await s.make(kind, 'Also mine', inside, both)
      await s.make(kind, 'Theirs', outside, both)
      await publish(s, both)
      const path = `changes/${await latest(admin)}/bundle`
      const said = await refusedNaming(await member(path), 'Theirs')
      expect(said.detail).not.toContain('Also mine')
      await given(await everyone(path))
      await given(await admin(path))
    }, 60_000)

  test('a page stands where the change had it, moved or deleted since', async () => {
    const s = await workspaceSite()
    const inside = await s.folder('document', 'Inside')
    const outside = await s.folder('document', 'Outside')
    const { member, everyone, admin } = await people(s, 'document', inside)
    const moved = await s.make('document', 'Moved', outside)
    const gone = await s.make('document', 'Gone', outside)
    const move = await s.workspace('Move')
    expect(
      await s.status(s.h, 'PUT', `${V1}/document/${moved}/move`, { target: { id: inside } }, move),
    ).toBe(200)
    await publish(s, move)
    const moving = `changes/${await latest(admin)}/bundle`
    await refusedNaming(await member(moving), 'Moved')
    await given(await everyone(moving))

    const removal = await s.workspace('Removal')
    expect(
      await s.status(s.h, 'PUT', `${V1}/document/${gone}/move-to-recycle-bin`, {}, removal),
    ).toBe(200)
    await publish(s, removal, ['page-deleted'])
    const removing = `changes/${await latest(admin)}/bundle`
    await refusedNaming(await member(removing), 'Gone')
    expect(await s.status(s.h, 'DELETE', `${V1}/recycle-bin/document/${gone}`)).toBe(200)
    await given(await everyone(removing))
    await given(await admin(removing))

    // One that took away a page of their own is theirs to take, though it is in the bin.
    const own = await s.make('document', 'Own', inside)
    const tidy = await s.workspace('Tidy')
    expect(await s.status(s.h, 'PUT', `${V1}/document/${own}/move-to-recycle-bin`, {}, tidy)).toBe(
      200,
    )
    await publish(s, tidy, ['page-deleted'])
    await given(await member(`changes/${await latest(admin)}/bundle`))
  }, 60_000)

  for (const kind of KINDS)
    test(`${kind}: says only what its reader may open`, async () => {
      const s = await workspaceSite()
      const inside = await s.folder(kind, 'Inside')
      const outside = await s.folder(kind, 'Outside')
      const limited = await s.person('limited', [], { ...s.startingAt(kind, inside), ...PULLS })
      const member = await remoteAs(limited)
      const all = await remoteAs(s.h)
      const both = await s.workspace('Both')
      const mine = await s.make(kind, 'Also mine', inside, both)
      const theirs = await s.make(kind, 'Theirs', outside, both)
      await publish(s, both)
      const id = await latest(all)

      const said = async (who: Harness, remote: Remote) => {
        const texts: string[] = []
        for (const answer of [
          await s.send(who, 'GET', `${CHANGES}/${id}?undo=true`),
          await remote(`changes/${id}`),
        ]) {
          await given(answer)
          const text = await answer.text()
          const { pageChanges } = JSON.parse(text) as { pageChanges: Array<{ key: string }> }
          texts.push(text)
          expect(pageChanges.map(({ key }) => key.toLowerCase()).sort()).toEqual(
            (who === s.h ? [mine, theirs] : [mine]).map((key) => key.toLowerCase()).sort(),
          )
        }
        return texts.join()
      }
      const toMember = await said(limited, member)
      expect(toMember).toContain('Also mine')
      expect(toMember).not.toContain('Theirs')
      expect(toMember.toLowerCase()).not.toContain(theirs.toLowerCase())
      expect(await said(s.h, all)).toContain('Theirs')

      for (const answer of [
        await s.send(limited, 'GET', `${CHANGES}/${id}/revert`),
        await s.send(limited, 'POST', `${CHANGES}/${id}/revert`, {}),
        await s.send(limited, 'GET', CHANGES),
        await member('changes'),
        await member(`changes/${id}/revert`),
      ])
        expect(await answer.text()).not.toContain('Theirs')
    }, 60_000)

  test('a page is said by where the change had it, once it is binned or deleted for good', async () => {
    const s = await workspaceSite()
    const inside = await s.folder('document', 'Inside')
    const outside = await s.folder('document', 'Outside')
    const limited = await s.person('limited', [], { ...s.startingAt('document', inside), ...PULLS })
    const all = await remoteAs(s.h)
    const own = await s.make('document', 'Own', inside)
    const gone = await s.make('document', 'Gone', outside)
    const moved = await s.make('document', 'Moved', outside)
    const tidy = await s.workspace('Tidy')
    for (const key of [own, gone])
      expect(
        await s.status(s.h, 'PUT', `${V1}/document/${key}/move-to-recycle-bin`, {}, tidy),
      ).toBe(200)
    expect(
      await s.status(s.h, 'PUT', `${V1}/document/${moved}/move`, { target: { id: inside } }, tidy),
    ).toBe(200)
    await publish(s, tidy, ['page-deleted'])
    const id = await latest(all)
    const told = async () => {
      const text = await (await s.send(limited, 'GET', `${CHANGES}/${id}`)).text()
      expect(text).not.toContain('Gone')
      const { pageChanges } = JSON.parse(text) as { pageChanges: Array<{ key: string }> }
      return new Set(pageChanges.map(({ key }) => key.toLowerCase()))
    }
    const theirs = new Set([own.toLowerCase(), moved.toLowerCase()])
    expect(await told()).toEqual(theirs)
    for (const key of [own, gone])
      expect(await s.status(s.h, 'DELETE', `${V1}/recycle-bin/document/${key}`)).toBe(200)
    expect(await told()).toEqual(theirs)
  }, 60_000)

  test('names five of what is closed, and counts the rest', async () => {
    const s = await workspaceSite()
    const inside = await s.folder('document', 'Inside')
    const { member, admin } = await people(s, 'document', inside)
    const many = await s.workspace('Many')
    for (let i = 1; i <= 7; i++) await s.make('document', `Closed ${i}`, null, many)
    await publish(s, many)
    const said = await refusedNaming(await member(`changes/${await latest(admin)}/bundle`))
    expect(said.detail.match(/"Closed \d"/g)?.length).toBe(5)
    expect(said.detail).toContain('and 2 more')
  }, 60_000)
})

describe(`the page edits since a time (${dialectUnderTest})`, () => {
  for (const kind of KINDS)
    test(`${kind}: whole, by who may open all of them`, async () => {
      const s = await workspaceSite()
      const inside = await s.folder(kind, 'Inside')
      const outside = await s.folder(kind, 'Outside')
      const theirs = await s.make(kind, 'Theirs', outside)
      const { member, everyone, admin } = await people(s, kind, inside)
      await Bun.sleep(1100)
      const path = `changes/since?at=${encodeURIComponent(new Date().toISOString())}`
      await Bun.sleep(1100)
      await s.make(kind, 'Mine', inside)
      await given(await member(path))
      expect(
        await s.status(s.h, 'PUT', `${V1}/${kind}/${theirs}`, s.body(kind, 'Secret', null)),
      ).toBe(200)
      await refusedNaming(await member(path), 'Secret')
      await given(await everyone(path))
      await given(await admin(path))
    }, 60_000)

  test('a page stands where it was then, moved or deleted since', async () => {
    const s = await workspaceSite()
    const inside = await s.folder('document', 'Inside')
    const outside = await s.folder('document', 'Outside')
    const { member, everyone } = await people(s, 'document', inside)
    const moved = await s.make('document', 'Moved', outside)
    const gone = await s.make('document', 'Gone', outside)
    const own = await s.make('document', 'Own', inside)
    const since = async () => {
      await Bun.sleep(1100)
      const path = `changes/since?at=${encodeURIComponent(new Date().toISOString())}`
      await Bun.sleep(1100)
      return path
    }
    const put = async (key: string, to: string, body: object) =>
      expect(await s.status(s.h, 'PUT', `${V1}/document/${key}/${to}`, body)).toBe(200)
    const first = await since()
    await put(own, 'move-to-recycle-bin', {})
    await given(await member(first))
    const second = await since()
    await put(moved, 'move', { target: { id: inside } })
    await refusedNaming(await member(second), 'Moved')
    const third = await since()
    await put(gone, 'move-to-recycle-bin', {})
    await refusedNaming(await member(third), 'Gone')
    expect(await s.status(s.h, 'DELETE', `${V1}/recycle-bin/document/${gone}`)).toBe(200)
    await refusedNaming(await member(third), 'Gone')
    await given(await everyone(third))
  }, 60_000)
})

/** Pages, media and Library items out of and into the recycle bin, by who starts at Inside. */
describe(`what is or was in the recycle bin (${dialectUnderTest})`, () => {
  const TREES = ['document', 'media', 'element'] as const
  async function binSite(kind: (typeof TREES)[number]) {
    const s = await workspaceSite()
    const inside = await s.folder(kind, 'Inside')
    const outside = await s.folder(kind, 'Outside')
    const { member, everyone, admin } = await people(s, kind, inside)
    const put = async (key: string, to: string, body: object, workspace?: string) => {
      const done = await s.send(s.h, 'PUT', `${V1}/${kind}/${key}/${to}`, body, workspace)
      expect(done.status, await done.clone().text()).toBe(200)
    }
    const bin = (key: string) => put(key, 'move-to-recycle-bin', {})
    const restore = async (key: string, to: string) => {
      const path = `${V1}/recycle-bin/${kind}/${key}/restore`
      const done = await s.send(s.h, 'PUT', path, { target: { id: to } })
      expect(done.status, await done.clone().text()).toBe(200)
    }
    const since = async () => {
      await Bun.sleep(1100)
      const path = `changes/since?at=${encodeURIComponent(new Date().toISOString())}`
      await Bun.sleep(1100)
      return path
    }
    /** Made in a change that is closed, as a deletion closes it. */
    const made = async (name: string, parent: string) => {
      const key = await s.make(kind, name, parent)
      await bin(await s.make(kind, `After ${name}`, inside))
      return key
    }
    const edit = async (key: string, name: string) =>
      expect(await s.status(s.h, 'PUT', `${V1}/${kind}/${key}`, s.body(kind, name, null))).toBe(200)
    return { s, inside, outside, member, everyone, admin, put, bin, restore, since, made, edit }
  }

  for (const kind of TREES) {
    test(`${kind}: in the bin now, it is judged by where it stood`, async () => {
      const { s, inside, outside, member, everyone, bin, since, made } = await binSite(kind)
      // Made in the change that bins them, and in one before it.
      const own = [await made('Own', inside), await s.make(kind, 'New', inside)]
      const theirs = [await made('Theirs', outside), await s.make(kind, 'Their new', outside)]
      for (const [mine, closed] of [own, theirs].map((_, i) => [own[i], theirs[i]] as const)) {
        const first = await since()
        await bin(mine as string)
        await given(await member(first))
        const second = await since()
        await bin(closed as string)
        await refusedNaming(await member(second), closed === theirs[0] ? 'Theirs' : 'Their new')
        await given(await everyone(second))
      }
    }, 60_000)

    test(`${kind}: in the bin then, it is judged by where it was binned from`, async () => {
      const { inside, outside, member, everyone, bin, restore, since, made } = await binSite(kind)
      const own = await made('Own', inside)
      const theirs = await made('Theirs', outside)
      await bin(own)
      await bin(theirs)
      const first = await since()
      await restore(own, inside)
      await given(await member(first))
      await bin(own)
      await given(await member(first))
      const second = await since()
      await restore(theirs, inside)
      await refusedNaming(await member(second), 'Theirs')
      await given(await everyone(second))
      // In the bin both then and now, with where it came from last being theirs.
      await bin(theirs)
      await refusedNaming(await member(second), 'Theirs')
      await given(await everyone(second))
    }, 60_000)

    test(`${kind}: moved out of the bin, it is judged by where it was binned from`, async () => {
      const { inside, outside, member, everyone, put, bin, since, made } = await binSite(kind)
      const theirs = await made('Theirs', outside)
      await bin(theirs)
      const at = await since()
      await put(theirs, 'move', { target: { id: inside } })
      await refusedNaming(await member(at), 'Theirs')
      await given(await everyone(at))
    }, 60_000)

    test(`${kind}: published by a workspace that takes one out of the bin, the same`, async () => {
      const { s, inside, outside, member, everyone, admin, put, bin, since, made } =
        await binSite(kind)
      const [own, theirs] = [await made('Own', inside), await made('Theirs', outside)]
      await bin(own)
      await bin(theirs)
      for (const [key, closed] of [
        [own, false],
        [theirs, true],
      ] as const) {
        const at = await since()
        const back = await s.workspace(`Back ${key}`)
        await put(key, 'move', { target: { id: inside } }, back)
        await publish(s, back)
        for (const path of [at, `changes/${await latest(admin)}/bundle`]) {
          if (closed) await refusedNaming(await member(path), 'Theirs')
          else await given(await member(path))
          await given(await everyone(path))
        }
      }
    }, 60_000)

    test(`${kind}: a change that takes one out of the bin, by where it was binned from`, async () => {
      const { inside, outside, member, everyone, admin, bin, restore, made } = await binSite(kind)
      const own = await made('Own', inside)
      const theirs = await made('Theirs', outside)
      await bin(own)
      await bin(theirs)
      const closing = async () => `changes/${await latest(admin)}/bundle`
      await restore(own, inside)
      await given(await member(await closing()))
      await restore(theirs, inside)
      const restoring = await closing()
      await refusedNaming(await member(restoring), 'Theirs')
      await given(await everyone(restoring))
    }, 60_000)
  }

  test('what is below a page binned since stands where that stood', async () => {
    const { inside, outside, member, everyone, bin, since, made, edit } = await binSite('document')
    const [mine, closed] = [await made('Section', inside), await made('Closed section', outside)]
    const [below, theirs] = [await made('Below', mine), await made('Their page', closed)]
    const first = await since()
    await edit(below, 'Below, edited')
    await bin(mine)
    await given(await member(first))
    const second = await since()
    await edit(theirs, 'Their page, edited')
    await bin(closed)
    await refusedNaming(await member(second), 'Closed section')
    await given(await everyone(second))
  }, 60_000)

  test('moved in from elsewhere since and then binned, it is not given', async () => {
    const { inside, outside, member, everyone, put, bin, since, made } = await binSite('document')
    const moved = await made('Moved', outside)
    const at = await since()
    await put(moved, 'move', { target: { id: inside } })
    await bin(moved)
    await refusedNaming(await member(at), 'Moved')
    await given(await everyone(at))
  }, 60_000)
})

describe(`a conflict's id (${dialectUnderTest})`, () => {
  const guess = (value: string) =>
    new Bun.CryptoHasher('sha256').update(value).digest('hex').slice(0, 32)
  const conflicting = async () => {
    const s = await workspaceSite()
    const key = await s.make('document', 'Closed', null)
    const spring = await s.workspace('Spring')
    const pricing = await s.workspace('Pricing')
    const edit = async (name: string, workspace: string) =>
      expect(
        await s.status(
          s.h,
          'PUT',
          `${V1}/document/${key}`,
          s.body('document', name, null),
          workspace,
        ),
      ).toBe(200)
    await edit('One', spring)
    await edit('Two', pricing)
    return { s, key, spring, pricing }
  }
  const at = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString()

  test('beside a scheduled workspace, is no way to check a guess, and still answers it', async () => {
    const { s, spring, pricing } = await conflicting()
    const schedule = (who: Harness, workspace: string, days: number, answers?: object) =>
      s.send(who, 'POST', `${WORKSPACES}/${workspace}/publish`, {
        at: at(days),
        ...(answers ? { answers } : {}),
      })
    expect((await schedule(s.h, spring, 1)).status).toBe(200)
    // In the one workspace alone, so not given the other's value.
    const member = await s.person('one', [pricing])
    const asked = async () => {
      const met = await schedule(member, pricing, 2)
      expect(met.status, await met.clone().text()).toBe(409)
      return ((await met.json()) as { conflicts: Array<{ id: string; theirs?: unknown }> })
        .conflicts
    }
    const conflicts = await asked()
    expect(conflicts.length).toBeGreaterThan(0)
    for (const { id, ...rest } of conflicts) {
      expect('theirs' in rest).toBe(false)
      expect(id).not.toContain(guess('One').slice(0, 12))
    }
    expect((await asked()).map((c) => c.id)).toEqual(conflicts.map((c) => c.id))
    const answers = Object.fromEntries(conflicts.map((c) => [c.id, 'mine']))
    const settled = await schedule(member, pricing, 2, answers)
    expect(settled.status, await settled.clone().text()).toBe(200)
  }, 60_000)

  test('in a release, the same', async () => {
    const { s, key, spring, pricing } = await conflicting()
    const made = await s.send(s.h, 'POST', RELEASES, {
      name: 'January',
      workspaces: [spring, pricing],
    })
    expect(made.status).toBe(201)
    const release = ((await made.json()) as { key: string }).key
    const { conflicts } = (await (await s.send(s.h, 'GET', `${RELEASES}/${release}`)).json()) as {
      conflicts: Array<{ id: string; key: string; field: string }>
    }
    expect(conflicts.length).toBeGreaterThan(0)
    for (const { id, field } of conflicts)
      for (const [first, theirs, second, mine] of [
        [spring, 'One', pricing, 'Two'],
        [pricing, 'Two', spring, 'One'],
      ] as const)
        expect(id).not.toBe(
          guess(JSON.stringify([key, field, first, guess(theirs), second, guess(mine)])).slice(
            0,
            16,
          ),
        )
  }, 60_000)
})
