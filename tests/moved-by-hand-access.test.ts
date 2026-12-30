/**
 * Story 1067: media, Library items and Library folders moved by hand in Main are judged by where
 * they stood at the time asked for, as well as where they are.
 */

import { describe, expect, test } from 'bun:test'
import {
  DocumentPermissions as D,
  ElementPermissions as E,
  MediaPermissions as M,
  RemotePermissions,
} from '@crombolo/core'
import { AuditLog, DbDate } from '@crombolo/data'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { remoteAs } from './support/remote-as.ts'
import { closeSites, WORKSPACES, workspaceSite } from './support/workspace-site.ts'

closeSites()

const PULLS = {
  fallbackPermissions: [
    ...Object.values(D),
    ...Object.values(E),
    ...Object.values(M),
    RemotePermissions.Pull,
  ],
}
const TREES = ['media', 'element'] as const
const MOVED = ['media', 'element', 'folder'] as const
type Moved = (typeof MOVED)[number]

async function movingSite(what: Moved) {
  const kind = what === 'folder' ? 'element' : what
  const s = await workspaceSite()
  const inside = await s.folder(kind, 'Inside')
  const outside = await s.folder(kind, 'Outside')
  const limited = { ...s.startingAt(kind, inside), ...PULLS }
  const member = await remoteAs(await s.person('limited', [], limited))
  const everyone = await remoteAs(await s.person('everywhere', [], PULLS))
  const folderIn = async (name: string, parent: string) => {
    if (kind === 'media') return s.make('media', name, parent)
    const id = crypto.randomUUID()
    const done = await s.send(s.h, 'POST', `${V1}/element/folder`, {
      id,
      name,
      parent: { id: parent },
    })
    expect(done.status, await done.clone().text()).toBe(201)
    return id
  }
  const make = (name: string, parent: string) =>
    what === 'folder' ? folderIn(name, parent) : s.make(kind, name, parent)
  const move = async (key: string, to: string, workspace?: string, as = what) => {
    const path = `${V1}/${as === 'folder' ? 'element/folder' : kind}/${key}/move`
    const done = await s.send(s.h, 'PUT', path, { target: { id: to } }, workspace)
    expect(done.status, await done.clone().text()).toBe(200)
  }
  const edit = async (key: string, name: string) => {
    const [path, body] =
      what === 'folder'
        ? [`element/folder/${key}`, { name }]
        : [`${kind}/${key}`, s.body(kind, name, null)]
    const done = await s.send(s.h, 'PUT', `${V1}/${path}`, body)
    expect(done.status, await done.clone().text()).toBe(200)
  }
  const since = async () => {
    await Bun.sleep(1100)
    const path = `changes/since?at=${encodeURIComponent(new Date().toISOString())}`
    await Bun.sleep(1100)
    return path
  }
  return { s, kind, inside, outside, member, everyone, folderIn, make, move, edit, since } as const
}

const given = async (answer: Response) =>
  expect(answer.status, answer.ok ? '' : await answer.clone().text()).toBe(200)
const refused = async (answer: Response, name: string) => {
  expect(answer.status).toBe(403)
  const text = await answer.text()
  expect(text).toContain(`\\"${name}\\"`)
  expect(text).not.toContain('Outside')
}

for (const what of MOVED)
  describe(`${what} moved by hand (${dialectUnderTest}, story 1067)`, () => {
    test('from a folder closed to them, it is not given; from one of theirs, it is', async () => {
      const { inside, member, everyone, outside, folderIn, make, move, edit, since } =
        await movingSite(what)
      const own = await make('Own', inside)
      const theirs = await make('Theirs', outside)
      const below = await folderIn('Below', inside)
      const first = await since()
      await edit(own, 'Own, edited')
      await move(own, below)
      await given(await member(first))
      const second = await since()
      await edit(theirs, 'Theirs, edited')
      await move(theirs, inside)
      await move(theirs, below)
      await refused(await member(second), 'Theirs, edited')
      await given(await everyone(second))
      const third = await since()
      await edit(theirs, 'Theirs, again')
      await given(await member(third))
    }, 60_000)

    test('where nothing says where it was, only who may open every one is given it', async () => {
      aboutMain('1119')
      const { s, inside, member, everyone, folderIn, make, move, since } = await movingSite(what)
      const own = await make('Own', inside)
      const below = await folderIn('Below', inside)
      const at = await since()
      await move(own, below)
      await given(await member(at))
      // As the release before this one wrote it.
      await s.h.server.db.q
        .updateTable('audit_entry')
        .set({ detail: null })
        .where('entity_key', '=', own)
        .execute()
      await refused(await member(at), 'Own')
      await given(await everyone(at))
    }, 60_000)

    test('the log says nothing of where it was to whoever reads it', async () => {
      const { s, inside, outside, make, move } = await movingSite(what)
      const theirs = await make('Theirs', outside)
      await move(theirs, inside)
      const { items } = await new AuditLog(s.h.server.db).query({ entityKey: theirs })
      expect(items.map((each) => each.action)).toContain('Move')
      expect(JSON.stringify(items)).not.toContain(outside)
    }, 60_000)
  })

for (const kind of TREES)
  describe(`${kind} beside a move by hand (${dialectUnderTest}, story 1067)`, () => {
    test('what is in a folder moved in stands where the folder did', async () => {
      const { s, inside, outside, member, everyone, folderIn, move, since } = await movingSite(kind)
      const folder = await folderIn('Carried', outside)
      const within = await s.make(kind, 'Within', folder)
      const at = await since()
      await move(folder, inside, undefined, kind === 'element' ? 'folder' : kind)
      const saved = await s.send(
        s.h,
        'PUT',
        `${V1}/${kind}/${within}`,
        s.body(kind, 'Within, edited', null),
      )
      expect(saved.status).toBe(200)
      await refused(await member(at), 'Within, edited')
      await given(await everyone(at))
    }, 60_000)

    test('moved by a publish, it is judged by where it was before', async () => {
      const { s, inside, outside, member, everyone, folderIn, make, move, since } =
        await movingSite(kind)
      const [own, theirs] = [await make('Own', inside), await make('Theirs', outside)]
      const below = await folderIn('Below', inside)
      for (const [key, closed] of [
        [own, false],
        [theirs, true],
      ] as const) {
        const at = await since()
        const workspace = await s.workspace(`Move ${key}`)
        await move(key, below, workspace)
        const done = await s.send(s.h, 'POST', `${WORKSPACES}/${workspace}/publish`, {})
        expect(done.status, await done.clone().text()).toBe(200)
        if (closed) await refused(await member(at), 'Theirs')
        else await given(await member(at))
        await given(await everyone(at))
      }
    }, 60_000)

    test('where the log no longer goes back to then, nothing says', async () => {
      const { s, inside, member, everyone, make, edit, since } = await movingSite(kind)
      const own = await make('Own', inside)
      const at = await since()
      await edit(own, 'Own, edited')
      await given(await member(at))
      await s.h.server.db.q
        .deleteFrom('audit_entry')
        .where('occurred_at', '<', DbDate.toDb(new Date(Date.now() - 500)))
        .execute()
      await make('Later', inside)
      await refused(await member(at), 'Own, edited')
      await given(await everyone(at))
    }, 60_000)
  })
