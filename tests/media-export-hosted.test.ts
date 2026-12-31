/**
 * Story 845: `media export --profile` writes a hosted site's media library out as files in
 * folders, as it does this one's: what the person may open, going on from where it stopped,
 * and inside --out alone whatever the site answers.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { MediaFileStore, type MediaStore } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { outName } from '../packages/cli/src/support/media-export.ts'
import type { Ran } from './support/command.ts'
import { DE, picture } from './support/media-languages.ts'
import { hostedMedia } from './support/media-transfer.ts'
import { commandBesideLive } from './support/published.ts'

const cleanup: Array<() => Promise<unknown> | unknown> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})
const { refused, unavailable, not_found } = ERROR_KINDS

interface Exported {
  files: number
  bytes: number
  skipped: number
  missing: string[]
}
const json = <T = Exported>(run: Ran): T => {
  expect(run.code, run.err).toBe(0)
  return JSON.parse(run.out) as T
}
const tree = (dir: string) =>
  existsSync(dir)
    ? readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((entry) => !entry.isDirectory())
        .map((entry) => join(entry.parentPath, entry.name).slice(dir.length + 1))
        .sort()
    : []

describe('media export from a hosted site', () => {
  test('the same tree, one language alone, and again from where it stopped', async () => {
    const h = await hostedMedia(cleanup)
    h.put('photos/cove.guide', 'cove')
    h.put('photos/cove.de-DE.guide', 'bucht')
    h.put('photos/spring/Lake View.png', picture(4, 3))
    h.put('photos/spring/Notes.txt', 'a note')
    h.put('photos/spring/notes.txt.d/notes.txt', 'another')
    expect((await h.run('media', 'import', 'photos')).code).toBe(0)
    const at = (path: string) => readFileSync(join(h.dir, path), 'utf8')

    const out = ['media', 'export', '--out', 'out', '-o', 'json']
    expect(json(await h.run(...out))).toMatchObject({ files: 5, skipped: 0, missing: [] })
    expect(tree(join(h.dir, 'out'))).toEqual([
      'cove.de-DE.guide',
      'cove.guide',
      'spring/lake-view.png',
      'spring/notes.txt',
      'spring/notes.txt.d/notes.txt',
    ])
    expect(at('out/cove.de-DE.guide')).toBe('bucht')
    expect(readFileSync(join(h.dir, 'out/spring/lake-view.png'))).toEqual(
      readFileSync(join(h.dir, 'photos/spring/Lake View.png')),
    )

    rmSync(join(h.dir, 'out/cove.guide'))
    writeFileSync(join(h.dir, 'out/spring/notes.txt'), 'A NOTE')
    writeFileSync(join(h.dir, 'out/.cove.guide.part'), 'co')
    expect(json(await h.run(...out))).toMatchObject({ files: 2, bytes: 10, skipped: 3 })
    expect([at('out/cove.guide'), at('out/spring/notes.txt')]).toEqual(['cove', 'a note'])
    expect(tree(join(h.dir, 'out'))).toHaveLength(5)

    await h.run('media', 'export', '--culture', 'de-de', '--out', 'german')
    expect(at('german/cove.guide')).toBe('bucht')
    expect(tree(join(h.dir, 'german'))).not.toContain('cove.de-DE.guide')
    expect(
      json(await h.run('media', 'export', '/spring', '--out', 'one', '-o', 'json')).files,
    ).toBe(3)
    expect(tree(join(h.dir, 'one'))).toContain('spring/notes.txt')

    // A file the store has lost is named, and the rest are written.
    const { file } = json<{ file: string }>(
      await h.run('media', 'show', '/spring/Notes.txt', '-o', 'json'),
    )
    rmSync(join(h.s.h.server.config.mediaDir, file.replace('/media/', '')))
    const without = await h.run('media', 'export', '/spring', '--out', 'two', '-o', 'json')
    expect(json(without)).toMatchObject({ files: 2, missing: ['Notes.txt'] })
    for (const args of [['/Nowhere'], ['--culture', 'nl-NL']])
      expect((await h.run('media', 'export', ...args, '--out', 'x')).code).toBe(not_found.exitCode)
  }, 120_000)

  test('protected media goes only to someone who may open it', async () => {
    const h = await hostedMedia(cleanup)
    h.put('files/Brand/logo.txt', 'logo')
    h.put('files/Board/minutes.txt', 'minutes')
    await h.run('media', 'import', 'files')
    const access = await h.run('media', 'access', 'set', '/Board', '--back-office-only')
    expect(access.code, access.err).toBe(0)
    expect(json(await h.run('media', 'export', '--out', 'all', '-o', 'json')).files).toBe(2)
    const key = async (ref: string) =>
      json<{ key: string }>(await h.run('media', 'show', ref, '-o', 'json')).key
    const token = await h.personAt('brandEditors', await key('/Brand'))
    expect(
      json(await h.runAs(token, ['media', 'export', '--out', 'hers', '-o', 'json'])).files,
    ).toBe(1)
    expect(tree(join(h.dir, 'hers'))).toEqual(['brand/logo.txt'])
    expect((await h.runAs(token, ['media', 'export', '/Board', '--out', 'board'])).code).toBe(
      not_found.exitCode,
    )
    const minutes = await h.route(`media-files/${await key('/Board/minutes.txt')}`, {}, token)
    expect(minutes.status).toBe(404)
    expect((await h.route(`media-files?under=${await key('/Board')}`, {}, token)).status).toBe(404)
  }, 120_000)
})

interface Entry {
  key: string
  name: string
  main?: string | null
  files?: Array<{ culture: string | null; extension: string }>
  inside?: Entry[]
  body?: () => Response
}

/** A site answering whatever a test says, and an empty folder to export into. */
function hostile(top: Entry[]) {
  const all = new Map<string, Entry>()
  const know = (entries: Entry[]) => {
    for (const entry of entries) {
      all.set(entry.key, entry)
      know(entry.inside ?? [])
    }
  }
  know(top)
  const page = (items: Entry[]) =>
    Response.json({
      total: items.length,
      culture: null,
      items: items.map(({ key, name, main = null, files = [] }) => ({ key, name, main, files })),
    })
  const server: ReturnType<typeof Bun.serve> = Bun.serve({
    port: 0,
    fetch(request) {
      const { pathname, searchParams, origin } = new URL(request.url)
      if (pathname === '/.well-known/crombolo-remote')
        return Response.json({
          protocol: 'crombolo-remote',
          versions: ['1'],
          name: 'Hostile',
          api: `${origin}/crombolo/remote/v1`,
          auth: {},
          capabilities: ['media-transfer'],
          environments: [{ id: 'production', name: 'production', protected: false }],
        })
      const under = searchParams.get('under')
      if (pathname.endsWith('/media-files'))
        return page(under ? (all.get(under)?.inside ?? []) : top)
      const entry = all.get(decodeURIComponent(pathname.split('/').at(-1) ?? ''))
      return entry?.body?.() ?? file(entry?.key ?? '')
    },
  })
  cleanup.push(() => server.stop(true))
  const dir = mkdtempSync(join(process.cwd(), 'output', 'media-hostile-'))
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'profiles'), `[bad]\nurl = "http://localhost:${server.port}"\n`)
  mkdirSync(join(dir, 'out'))
  return {
    dir,
    out: join(dir, 'out'),
    run: () =>
      commandBesideLive(['media', 'export', '--out', 'out', '--profile', 'bad'], {
        cwd: dir,
        env: {
          ...process.env,
          CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
          CROMBOLO_TOKEN: 'a-token',
        },
      }),
  }
}
const file = (text: string, size = text.length) =>
  new Response(text, { headers: { 'crombolo-file-size': String(size) } })
const plain = (extension = '.txt') => [{ culture: null, extension }]

describe('media export, whatever the site answers', () => {
  test('names that climb out, are kept by a system or are one on some disks stay inside, apart', async () => {
    const names = [
      '../../up.txt',
      '/etc/passwd.txt',
      'C:\\Windows\\win.txt',
      '..',
      '.bashrc',
      'con.txt',
      'Photo.txt',
      'photo.TXT',
      'PHOTO',
      'a\u0000b.txt',
      'n'.repeat(400),
    ]
    const h = hostile([
      ...names.map((name, n) => ({ key: `file-${n}`, name, files: plain() })),
      { key: 'odd', name: 'odd', files: plain('/../../../odd') },
      {
        key: 'tongues',
        name: 'tongues.txt',
        main: 'en-US',
        files: [
          { culture: 'en-US', extension: '.txt' },
          { culture: '../../de', extension: '.txt' },
        ],
      },
      { key: 'up', name: '..', inside: [{ key: 'in', name: '../in.txt', files: plain() }] },
      { key: 'loop', name: 'loop', inside: [{ key: 'loop', name: 'loop' }] },
      { key: 'aux', name: 'AUX', inside: [{ key: 'in-aux', name: 'x.txt', files: plain() }] },
      { key: 'photo', name: 'photo.txt', inside: [{ key: 'p', name: 'p.txt', files: plain() }] },
    ])
    const done = await h.run()
    expect(done.code, done.err).toBe(0)
    expect(readdirSync(h.dir).sort()).toEqual(['out', 'profiles'])
    const written = tree(h.out)
    expect(written).toHaveLength(names.length + 1 + 2 + 3)
    expect(new Set(written.map((path) => path.toLowerCase())).size).toBe(written.length)
    for (const path of written)
      for (const part of path.split('/')) {
        expect(part).toMatch(/^[a-zA-Z0-9_][a-zA-Z0-9._-]*$/)
        expect(part).not.toMatch(/^(con|aux)(\.|$)/i)
        expect(part.length).toBeLessThan(250)
      }
    expect(written).toContain('_con.txt')
    expect(written).toContain('_aux/x.txt')
    expect(written.filter((path) => path.startsWith('photo'))).toEqual([
      'photo-2.txt',
      'photo-3.txt',
      'photo-4.txt/p.txt',
      'photo.txt',
    ])
    // The same names again, so a second run finds every file where it was.
    expect((await h.run()).code).toBe(0)
    expect(tree(h.out)).toEqual(written)
  }, 60_000)

  test('a link in the way is not followed', async () => {
    const h = hostile([
      { key: 'one', name: 'one.txt', files: plain() },
      { key: 'two', name: 'two', inside: [{ key: 'in', name: 'in.txt', files: plain() }] },
    ])
    writeFileSync(join(h.dir, 'mine.txt'), 'mine')
    mkdirSync(join(h.dir, 'elsewhere'))
    symlinkSync(join(h.dir, 'mine.txt'), join(h.out, 'one.txt'))
    symlinkSync(join(h.dir, 'mine.txt'), join(h.out, '.one.txt.part'))
    symlinkSync(join(h.dir, 'elsewhere'), join(h.out, 'two'))
    const done = await h.run()
    expect(done.code).toBe(refused.exitCode)
    expect(done.err).toContain('is not a folder')
    expect(readFileSync(join(h.dir, 'mine.txt'), 'utf8')).toBe('mine')
    expect(readFileSync(join(h.out, 'one.txt'), 'utf8')).toBe('one')
    expect(readdirSync(join(h.dir, 'elsewhere'))).toEqual([])
  }, 60_000)

  test('a file cut short, longer than it says, or of no size leaves nothing taken for it', async () => {
    const cut = () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('half'))
            controller.close()
          },
        }),
        { headers: { 'crombolo-file-size': '8' } },
      )
    for (const body of [cut, () => file('longer', 3), () => new Response('none')]) {
      const h = hostile([
        { key: 'whole', name: 'a.txt', files: plain() },
        { key: 'cut', name: 'b.txt', files: plain(), body },
      ])
      const done = await h.run()
      expect(done.code, done.err).toBe(unavailable.exitCode)
      expect(done.err).toContain('b.txt did not arrive whole')
      expect(tree(h.out)).toEqual(['a.txt'])
    }
  }, 60_000)

  test('a file said to be at another address is not fetched, and no sign-in goes there', async () => {
    const reached: string[] = []
    const bucket = Bun.serve({
      port: 0,
      fetch(request) {
        reached.push(request.url)
        return file('theirs')
      },
    })
    cleanup.push(() => bucket.stop(true))
    const h = hostile([
      {
        key: 'a',
        name: 'a.txt',
        files: plain(),
        body: () => Response.redirect(bucket.url.href, 302),
      },
    ])
    const done = await h.run()
    expect(done.code).toBe(refused.exitCode)
    expect(done.err).toContain('not followed')
    expect(reached).toEqual([])
    expect(tree(h.out)).toEqual([])
  }, 60_000)

  test('a large file is written as the disk takes it, with nothing left listening', async () => {
    const chunk = new Uint8Array(256 * 1024).fill(97)
    let left = 40
    const h = hostile([
      {
        key: 'large',
        name: 'large.txt',
        files: plain(),
        body: () =>
          new Response(
            new ReadableStream({
              pull(controller) {
                if (left-- > 0) controller.enqueue(chunk)
                else controller.close()
              },
            }),
            { headers: { 'crombolo-file-size': String(40 * chunk.length) } },
          ),
      },
    ])
    const done = await h.run()
    expect(done.code, done.err).toBe(0)
    expect(done.err).not.toContain('MaxListeners')
    expect(statSync(join(h.out, 'large.txt')).size).toBe(40 * chunk.length)
  }, 60_000)

  test('a name on disk is plain, whatever it was', () => {
    expect(['Hero Shot.JPG', 'NUL', 'com1.png', 'x.', 'é.png'].map(outName)).toEqual([
      'hero-shot.jpg',
      '_nul',
      '_com1.png',
      'x',
      'e.png',
    ])
  })
})

test('a file is put in the store from a stream, never read whole', async () => {
  const kept = new Map<string, Uint8Array>()
  const store: MediaStore = {
    description: 'a bucket',
    async get(key) {
      const held = kept.get(key)
      if (!held) return undefined
      return {
        key,
        size: held.length,
        etag: '1',
        contentType: 'image/png',
        bytes: async () => {
          if (key.endsWith('.json')) return held
          throw new Error('read whole')
        },
        stream: async () => new Blob([new Uint8Array(held)]).stream(),
      }
    },
    async put(key, body) {
      kept.set(key, new Uint8Array(await new Blob([body as Blob]).arrayBuffer()))
    },
    async delete(key) {
      kept.delete(key)
    },
    list: async (prefix) => [...kept.keys()].filter((key) => key.startsWith(prefix)),
  }
  const files = new MediaFileStore(store)
  const id = crypto.randomUUID()
  await files.saveTemporary(id, new File([picture(5, 7)], 'a.png'))
  const placed = await files.place(id)
  expect(placed).toMatchObject({ width: 5, height: 7, bytes: picture(5, 7).length })
  expect([...kept.keys()]).toEqual([(placed?.src ?? '').replace('/media/', '')])
})

test('the languages of an item are kept together where its name is taken', async () => {
  const both = [
    { culture: 'en-US', extension: '.txt' },
    { culture: DE, extension: '.txt' },
  ]
  const h = hostile([
    { key: 'a', name: 'Hero', main: 'en-US', files: both },
    { key: 'b', name: 'hero', main: 'en-US', files: both },
  ])
  expect((await h.run()).code).toBe(0)
  expect(tree(h.out)).toEqual(['hero-2.de-DE.txt', 'hero-2.txt', 'hero.de-DE.txt', 'hero.txt'])
})
