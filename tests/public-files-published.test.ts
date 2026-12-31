/**
 * Story 1221: a publish's public files are copied before it begins, so one that can't be refuses it
 * with nothing changed; a server killed at any point leaves each file whole, as it was or as it is to
 * be; and any server takes a file, publishes it and undoes it.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { publicLine, readPublicLine, type StopPoint } from '@crombolo/core'
import { PublicBlobRepository } from '@crombolo/data'
import { FileMergeRefused } from '../packages/server/src/file-merge-refused.ts'
import { mediaStoreFor } from '../packages/server/src/media-files.ts'
import { keptPublicBytes, PublicBytesLost } from '../packages/server/src/public-bytes.ts'
import { sweepPublicReady, withPublicReady } from '../packages/server/src/public-ready.ts'
import { dialectUnderTest } from './support/db.ts'
import { type DeployingSite, deployingSite, sha256 } from './support/deploying-site.ts'
import { BACKOFFICE, type Harness, ORIGIN, signedInServer } from './support/harness.ts'
import type { Cleanup } from './support/one-language-sites.ts'
import { stoppable } from './support/stops.ts'
import { undo, undone } from './support/undone.ts'

setDefaultTimeout(300_000)

const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

const API = `${BACKOFFICE}/crombolo/api`
const PNG = [0x89, 0x50, 0x4e, 0x47, 0xff, 0xfe, 0x00, 0x80]
const FIRST = new Uint8Array([...PNG, 1])
const SECOND = new Uint8Array([...PNG, 2])
const lineOf = (bytes: Uint8Array) => publicLine({ sha256: sha256(bytes), size: bytes.length })

const write = (file: string, bytes: Uint8Array) => {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, bytes)
}
/** Every file under a folder, hidden ones among them, with its bytes. */
const all = (dir: string): Record<string, number[]> =>
  existsSync(dir)
    ? Object.fromEntries(
        readdirSync(dir, { recursive: true, withFileTypes: true })
          .filter((entry) => entry.isFile())
          .map((entry) => join(entry.parentPath, entry.name))
          .sort()
          .map((file) => [file.slice(dir.length + 1), [...readFileSync(file)]]),
      )
    : {}

const setFile = (h: Harness, workspace: string, path: string, bytes: Uint8Array) =>
  h.call(`${API}/workspaces/${workspace}/public-files?path=${encodeURIComponent(path)}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/octet-stream', 'crombolo-sha256': sha256(bytes) },
    body: new Blob([bytes as Uint8Array<ArrayBuffer>]),
  })
const opened = async (h: Harness, name: string) => {
  const made = await h.post(`${API}/workspaces`, { name })
  expect(made.status, await made.clone().text()).toBe(201)
  return ((await made.json()) as { key: string }).key
}
const ok = async (response: Response) => {
  expect(response.status, await response.clone().text()).toBe(200)
  return response
}

describe('made ready before anything is written', () => {
  const folder = () => {
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    const root = mkdtempSync(join(process.cwd(), 'output', 'public-ready-'))
    cleanup.push(() => rmSync(root, { recursive: true, force: true }))
    return join(root, 'public')
  }
  const held = (place: (target: string) => void) => async () => ({
    ...(null as unknown as ReturnType<typeof keptPublicBytes>),
    keep: async (file: string) => ({ sha256: sha256(readFileSync(file)), size: 9 }),
    place: async (_: unknown, target: string) => place(target),
  })
  const failing = (error: Error) =>
    held((target) => {
      write(target, FIRST)
      throw error
    })

  test.each([
    ['a full disk', Object.assign(new Error('full'), { code: 'ENOSPC' }), 'There is no room for'],
    ['bytes that are lost', new PublicBytesLost({ sha256: 'a', size: 9 }), 'can’t be found'],
    ['a folder that can’t be written', new Error('EACCES'), 'can’t be written'],
  ])('%s refuses it in words, and leaves nothing', async (_, error, says) => {
    const dir = folder()
    write(join(dir, 'logo.png'), FIRST)
    let ran = false
    const tried = withPublicReady(
      { publicDir: dir, siteDir: folder() },
      failing(error),
      [{ key: 'public/logo.png', line: lineOf(SECOND) }],
      async () => {
        ran = true
      },
    )
    const refused = await tried.catch((thrown: unknown) => thrown)
    expect(refused).toBeInstanceOf(FileMergeRefused)
    expect((refused as Error).message).toContain(says)
    expect((refused as Error).message).toContain('nothing was changed')
    expect(ran).toBe(false)
    expect(all(dir)).toEqual({ 'logo.png': [...FIRST] })
  })

  test('a folder made for it goes again where nothing came of it', async () => {
    const dir = folder()
    await withPublicReady(
      { publicDir: dir, siteDir: folder() },
      held((target) => write(target, SECOND)),
      [{ key: 'public/logo.png', line: lineOf(SECOND) }],
      async (ready) => {
        expect(ready.putAt('public/logo.png', lineOf(FIRST), join(dir, 'x'))).toBe(false)
        expect(ready.putAt('public/logo.png', lineOf(SECOND), join(dir, 'x'))).toBe(true)
        rmSync(join(dir, 'x'))
      },
    )
    expect(existsSync(dir)).toBe(false)
  })

  test('what a stopped server made ready goes once it is an hour old', () => {
    const dir = folder()
    const [old, fresh] = [join(dir, '.publishing-a'), join(dir, '.publishing-b')]
    write(join(old, '0'), FIRST)
    write(join(fresh, '0'), FIRST)
    const hours = new Date(Date.now() - 2 * 60 * 60_000)
    for (const path of [join(old, '0'), old]) utimesSync(path, hours, hours)
    sweepPublicReady(dir)
    expect(readdirSync(dir)).toEqual(['.publishing-b'])
  })
})

describe(`any server takes one, publishes it and undoes it (${dialectUnderTest})`, () => {
  let site: DeployingSite
  test('each request on another server, with nothing on one’s own disk between them', async () => {
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    const shared = mkdtempSync(join(process.cwd(), 'output', 'public-servers-'))
    cleanup.push(() => rmSync(shared, { recursive: true, force: true }))
    site = await deployingSite({ config: { sqliteFile: join(shared, 'site.sqlite') } })
    cleanup.push(() => site.close())
    write(join(site.root, 'public', 'images/logo.png'), FIRST)
    const servers = [site.h]
    for (const nodeId of ['second', 'third']) {
      const h = await signedInServer({
        eachPublished: true,
        keepDatabase: true,
        config: { ...site.h.server.config, nodeId },
      })
      cleanup.push(() => h.db.close())
      servers.push(h)
    }
    const [one, two, three] = servers as [Harness, Harness, Harness]
    const served = async (h: Harness, path: string) => {
      await h.server.poll()
      const answered = await h.server.fetch(new Request(`${ORIGIN}${path}`))
      return answered.status === 200
        ? [...new Uint8Array(await answered.arrayBuffer())]
        : answered.status
    }

    const key = await opened(one, 'Logo')
    await ok(await setFile(one, key, 'images/logo.png', SECOND))
    await ok(await setFile(two, key, 'files/new.png', SECOND))
    expect(readdirSync(tmpdir()).filter((name) => name.startsWith('crombolo-public-file'))).toEqual(
      [],
    )
    // Not before it is published: not where it goes, and not where its bytes are kept.
    const kept = await new PublicBlobRepository(one.server.db).find(
      readPublicLine(lineOf(SECOND)) as { sha256: string; size: number },
    )
    expect(kept?.storedAs).toStartWith('.public/')
    for (const h of servers) {
      expect(await served(h, '/files/new.png')).toBe(404)
      expect(await served(h, `/media/${kept?.storedAs}`)).toBe(404)
      expect(await served(h, `/media/${encodeURIComponent(kept?.storedAs ?? '')}`)).toBe(404)
      expect(await served(h, '/images/logo.png')).toEqual([...FIRST])
    }

    const published = await ok(await two.post(`${API}/workspaces/${key}/publish`, {}))
    const { changeId } = (await published.json()) as { changeId: string }
    for (const h of servers) {
      expect(await served(h, '/files/new.png')).toEqual([...SECOND])
      expect(await served(h, '/images/logo.png')).toEqual([...SECOND])
    }
    await undone(three, changeId)
    for (const h of servers) {
      expect(await served(h, '/files/new.png')).toBe(404)
      expect(await served(h, '/images/logo.png')).toEqual([...FIRST])
    }
    expect(all(join(site.root, 'public'))).toEqual({ 'images/logo.png': [...FIRST] })
  })
})

const BEFORE = { 'gone.png': [...FIRST], 'images/logo.png': [...FIRST] }
const AFTER = { 'images/logo.png': [...SECOND], 'new/deep/file.png': [...SECOND] }

for (const beside of [false, true])
  describe(`a server killed ${beside ? 'beside another' : 'by itself'} (${dialectUnderTest})`, () => {
    test('a publish and its undo leave every public file whole, and nothing beside them', async () => {
      const s = await stoppable(cleanup, beside)
      const dir = join(s.root, 'public')
      write(join(dir, 'images/logo.png'), FIRST)
      write(join(dir, 'gone.png'), FIRST)
      const key = await opened(s.h, 'Files')
      await ok(await setFile(s.h, key, 'images/logo.png', SECOND))
      await ok(await setFile(s.h, key, 'new/deep/file.png', SECOND))
      await ok(
        await s.h.call(`${API}/workspaces/${key}/public-files?path=gone.png`, { method: 'DELETE' }),
      )
      const after = (point: StopPoint, path: string, nth = 1) =>
        s.killed({
          point,
          nth,
          requests: [{ method: 'POST', path, body: { accept: ['file-removed'] } }],
        })
      /** What is there once a server has started again, all but what is being made ready still. */
      const left = () =>
        s.started(async () =>
          Object.fromEntries(
            Object.entries(all(dir)).filter(([p]) => !p.startsWith('.publishing-')),
          ),
        )
      const publish = `${API}/workspaces/${key}/publish`
      expect(await after('publish:all-written', publish), s.answered()).toBe(true)
      expect(all(dir)).toMatchObject(BEFORE)
      expect(await left()).toEqual(BEFORE)
      expect(await after('publish:file-renamed', publish), s.answered()).toBe(true)
      expect(await left()).toEqual(AFTER)
      const asked = await s.started(async (h) => {
        const listed = async (query = '') =>
          (
            await h.json<{ items: Array<{ id: string; workspaceKey?: string }> }>(
              `${API}/changes${query}`,
            )
          ).items[0]
        // Asked of each server there is: one undo for them all.
        return (
          (await listed('?state=open'))?.workspaceKey ??
          (await undo(h, String((await listed())?.id))).change?.key
        )
      })
      const undoing = `${API}/workspaces/${asked}/publish`
      expect(await after('publish:all-written', undoing), s.answered()).toBe(true)
      expect(await left()).toEqual(AFTER)
      expect(await after('publish:to-place', undoing), s.answered()).toBe(true)
      expect(await left()).toEqual(BEFORE)
    })

    test('one finished after its prepared copy is gone takes the bytes from where they are kept', async () => {
      const s = await stoppable(cleanup, beside)
      const dir = join(s.root, 'public')
      const key = await opened(s.h, 'File')
      await ok(await setFile(s.h, key, 'logo.png', SECOND))
      expect(
        await s.killed({
          point: 'publish:to-place',
          requests: [{ method: 'POST', path: `${API}/workspaces/${key}/publish`, body: {} }],
        }),
        s.answered(),
      ).toBe(true)
      rmSync(dir, { recursive: true, force: true })
      await s.started(async () => null)
      expect(all(dir)).toEqual({ 'logo.png': [...SECOND] })
    })
  })

test('the bytes a line names are in the store, whole', async () => {
  const site = await deployingSite()
  cleanup.push(() => site.close())
  const key = await opened(site.h, 'Kept')
  await ok(await setFile(site.h, key, 'logo.png', SECOND))
  const store = keptPublicBytes(site.h.server.db, await mediaStoreFor(site.h.server.config))
  const file = await store.open({ sha256: sha256(SECOND), size: SECOND.length })
  expect([...((await file?.bytes()) ?? [])]).toEqual([...SECOND])
})
