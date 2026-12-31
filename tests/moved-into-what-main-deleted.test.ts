/** Story 1247: what a workspace moved into something Main then deletes can still be worked on there. */
import { describe, expect, test } from 'bun:test'
import { NodeRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { closeSites, WORKSPACES, workspaceSite } from './support/workspace-site.ts'

closeSites()

const KINDS = ['document', 'media', 'element'] as const
type Kind = (typeof KINDS)[number]

/** Below, with Deep in it, moved into Target in a workspace, and Target then deleted in Main. */
async function moved(kind: Kind, target: 'bin' | 'gone' = 'bin') {
  const s = await workspaceSite()
  const library = kind === 'element'
  const at = library ? 'element/folder' : kind
  const into = await s.folder(kind, 'Target')
  const elsewhere = await s.folder(kind, 'Elsewhere')
  const below = await s.make(kind, 'Below', null)
  const deep = library ? below : await s.make(kind, 'Deep', below)
  const own = await s.workspace('Own')
  const ok = async (method: string, path: string, body?: unknown, workspace?: string) => {
    const answer = await s.send(s.h, method, path, body, workspace)
    expect(answer.status, `${method} ${path}: ${await answer.clone().text()}`).toBeLessThan(300)
  }
  await ok('PUT', `${V1}/${kind}/${below}/move`, { target: { id: into } }, own)
  await ok('PUT', `${V1}/${at}/${into}/move-to-recycle-bin`, {})
  if (target === 'gone')
    await ok('DELETE', `${V1}/recycle-bin/${library ? 'element/folder' : kind}/${into}`)
  const nodes = new NodeRepository(s.h.server.db)
  /** What Main has it in, and whether it is in the recycle bin there. */
  const stands = async (key: string) => {
    const node = await nodes.byKey(key)
    if (!node) return 'deleted'
    const parent = node.parentId > 0 ? (await nodes.byId(node.parentId))?.text : 'top'
    return node.trashed ? 'binned' : (parent ?? null)
  }
  const publish = async () => {
    const answer = await s.send(s.h, 'POST', `${WORKSPACES}/${own}/publish`, {
      accept: ['page-deleted'],
    })
    const said = (await answer.json()) as { blockers?: string[] }
    return answer.status === 200 ? 'published' : (said.blockers ?? answer.status)
  }
  const move = (key: string, to: string | null) =>
    ok('PUT', `${V1}/${kind}/${key}/move`, { target: to ? { id: to } : null }, own)
  const bin = (key: string) => ok('PUT', `${V1}/${kind}/${key}/move-to-recycle-bin`, {}, own)
  return { ...s, at, into, elsewhere, below, deep, own, ok, stands, publish, move, bin }
}

for (const kind of KINDS)
  describe(`${kind} moved in a workspace into what Main then deletes (${dialectUnderTest})`, () => {
    test('can be moved somewhere else, as the publish asks, and is then published', async () => {
      const s = await moved(kind)
      const refused = await s.publish()
      expect(String(refused)).toContain('"Below": where it was moved to is in the recycle bin')
      expect(await s.stands(s.below)).toBe('top')
      const shown = await s.send(s.h, 'GET', `${V1}/${kind}/${s.deep}`, undefined, s.own)
      expect(((await shown.json()) as { isTrashed: boolean }).isTrashed).toBe(false)
      await s.move(s.below, s.elsewhere)
      expect(await s.publish()).toBe('published')
      expect(await s.stands(s.below)).toBe('Elsewhere')
    }, 60_000)

    for (const target of ['bin', 'gone'] as const)
      test(`can itself be deleted, and the move goes with it (${target})`, async () => {
        const s = await moved(kind, target)
        await s.bin(s.below)
        expect(await s.publish()).toBe('published')
        expect([await s.stands(s.below), await s.stands(s.deep)]).toEqual(['binned', 'binned'])
      }, 60_000)

    test('can be deleted for good', async () => {
      const s = await moved(kind)
      await s.ok('DELETE', `${V1}/${kind}/${s.below}`, undefined, s.own)
      expect(await s.publish()).toBe('published')
      expect(await s.stands(s.below)).toBe('deleted')
    }, 60_000)

    test('can be changed', async () => {
      const s = await moved(kind)
      const changed = { ...s.body(kind, 'Changed', null), parent: undefined }
      await s.ok('PUT', `${V1}/${kind}/${s.deep}`, changed, s.own)
      await s.move(s.below, null)
      expect(await s.publish()).toBe('published')
      expect(await s.nameOf(kind, s.deep)).toBe('Changed')
    }, 60_000)

    test('goes where it was moved once Main has that back', async () => {
      const s = await moved(kind)
      await s.ok('PUT', `${V1}/recycle-bin/${s.at}/${s.into}/restore`, { target: null })
      expect(await s.publish()).toBe('published')
      expect(await s.stands(s.below)).toBe('Target')
    }, 60_000)

    test('can be deleted by somebody who isn’t an administrator', async () => {
      const s = await moved(kind)
      const who = await s.person('limited', [s.own])
      const path = `${V1}/${kind}/${s.deep}/move-to-recycle-bin`
      const answer = await s.send(who, 'PUT', path, {}, s.own)
      expect(answer.status, await answer.clone().text()).toBe(200)
    }, 60_000)
  })

for (const kind of ['document', 'media'] as const)
  describe(`what is in a ${kind} moved so (${dialectUnderTest})`, () => {
    test('can be deleted, moved out or made there', async () => {
      const s = await moved(kind)
      const other = await s.make(kind, 'Other', s.below)
      const made = await s.make(kind, 'New', s.below, s.own)
      const found = await s.send(s.h, 'GET', `${V1}/${kind}/${made}`, undefined, s.own)
      expect(((await found.json()) as { isTrashed: boolean }).isTrashed).toBe(false)
      await s.move(other, s.elsewhere)
      await s.bin(s.deep)
      await s.move(s.below, null)
      expect(await s.publish()).toBe('published')
      expect(await Promise.all([s.below, s.deep, other, made].map(s.stands))).toEqual([
        'top',
        'binned',
        'Elsewhere',
        'Below',
      ])
    }, 60_000)
  })
