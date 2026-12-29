/**
 * Story 908: a recorded change, and the page edits since a time, are given only to who may open
 * all of it, and a conflict's id says nothing of a value somebody is not given.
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
