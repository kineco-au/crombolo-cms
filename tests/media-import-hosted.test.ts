/**
 * Story 845: `media import --profile` puts files in a hosted site's media library as it does in
 * this one's, a file at a time: again after a stop without sending what arrived, in a workspace
 * where Main takes none, within the site's limit, and refused before anything is sent where the
 * site would refuse it.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { rmSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { fileSystemMediaStore } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { expectServerError } from './support/answers.ts'
import type { Ran } from './support/command.ts'
import { BACKOFFICE } from './support/harness.ts'
import { DE, EN, FR, picture } from './support/media-languages.ts'
import { hostedMedia } from './support/media-transfer.ts'

const cleanup: Array<() => Promise<unknown> | unknown> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})
const { refused, usage, unavailable, not_found } = ERROR_KINDS

interface Imported {
  created: number
  folders: number
  skipped: number
  updated: number
  differs: string[]
  unsupported: string[]
  tooLarge: string[]
  links: string[]
  changed: boolean
}
const json = <T = Imported>(run: Ran): T => {
  expect(run.code, run.err).toBe(0)
  return JSON.parse(run.out) as T
}
const sha = (bytes: string | Uint8Array) =>
  new Bun.CryptoHasher('sha256').update(bytes).digest('hex')
const uploads = (asked: string[]) => asked.filter((each) => each.startsWith('PUT '))
const NOTHING = { created: 0, folders: 0, skipped: 0, updated: 0, changed: false }

describe('media import on a hosted site', () => {
  test('folders, items and files named for a language, then nothing to do', async () => {
    const h = await hostedMedia(cleanup)
    h.put('photos/cove.guide', 'cove')
    h.put('photos/cove.de-DE.guide', 'bucht')
    h.put('photos/cove.fr-FR.guide', 'anse')
    h.put('photos/spring/Lake View.png', picture(4, 3))
    h.put('photos/spring/notes.txt', 'a note')
    h.put('photos/empty.txt', '')
    h.put('photos/.hidden/secret.txt', 'secret')
    h.put('photos/.env', 'secret')
    symlinkSync(join(h.dir, 'profiles'), join(h.dir, 'photos/linked.txt'))
    symlinkSync(join(h.dir, 'photos/spring'), join(h.dir, 'photos/zlinked'))
    const into = ['media', 'import', 'photos']

    h.asked()
    const dry = await h.run(...into, '--dry-run')
    expect(dry.code, dry.err).toBe(0)
    expect(dry.out).toContain(
      '4 file(s) and 1 folder(s) to create, 0 already here, 2 to update, 2 link(s) left',
    )
    expect(uploads(h.asked())).toEqual([])
    expect(json<{ total: number }>(await h.run('media', 'list', '-o', 'json')).total).toBe(0)

    h.asked()
    const done = json(await h.run(...into, '-o', 'json'))
    expect(done).toEqual({
      created: 4,
      folders: 1,
      skipped: 0,
      updated: 2,
      differs: [],
      unsupported: [],
      tooLarge: [],
      links: ['linked.txt', 'zlinked'],
      changed: true,
    })
    expect(uploads(h.asked())).toHaveLength(6)
    const cove = json<{ languages: Array<{ culture: string; file: string }> }>(
      await h.run('media', 'show', '/cove.guide', '-o', 'json'),
    )
    expect(cove.languages.map((l) => l.culture)).toEqual([EN, DE, FR])
    const lake = json<Record<string, unknown>>(
      await h.run('media', 'show', '/spring/Lake View.png', '-o', 'json'),
    )
    expect(lake).toMatchObject({ width: 4, height: 3 })

    h.asked()
    expect(json(await h.run(...into, '-o', 'json'))).toMatchObject({
      ...NOTHING,
      skipped: 6,
    })
    expect(uploads(h.asked())).toEqual([])
    h.put('photos/cove.guide', 'cave')
    expect(json(await h.run(...into, '-o', 'json')).differs).toEqual(['cove.guide'])
    // As in the back office, a type goes only where it is allowed.
    const under = await h.run('media', 'import', 'photos/cove.guide', '--under', '/spring')
    expect(under.code).toBe(refused.exitCode)
    expect(under.err).toContain('"Guide" isn\'t allowed under "spring"')
    // Nothing waits in the store for a write that is over.
    expect(await fileSystemMediaStore(h.s.h.server.config.mediaDir).list('.temp/')).toEqual([])
  }, 120_000)

  test('one file: its name, words, focal point and language, and other words without its bytes', async () => {
    const h = await hostedMedia(cleanup)
    h.put('pixel.png', picture(8, 8))
    const hero = ['media', 'import', 'pixel.png', '--name', 'hero.png', '-o', 'json']
    expect(json(await h.run(...hero, '--alt', 'Dawn', '--focal', '0.4,0.6')).created).toBe(1)
    expect(json(await h.run('media', 'show', '/hero.png', '-o', 'json'))).toMatchObject({
      alt: 'Dawn',
      focal: { left: 0.4, top: 0.6 },
    })
    h.asked()
    expect(json(await h.run(...hero, '--alt', 'Dawn, "héro" – 夜明け'))).toMatchObject({
      updated: 1,
    })
    expect(uploads(h.asked())).toEqual([])
    expect(json(await h.run('media', 'show', '/hero.png', '-o', 'json'))).toMatchObject({
      alt: 'Dawn, "héro" – 夜明け',
      focal: { left: 0.4, top: 0.6 },
    })

    h.put('cove.guide', 'cove')
    h.put('bucht.guide', 'bucht')
    expect(json(await h.run('media', 'import', 'cove.guide', '-o', 'json')).created).toBe(1)
    const german = ['media', 'import', 'bucht.guide', '--name', 'cove.guide', '--culture', 'de-de']
    expect(json(await h.run(...german, '--alt', 'Die Bucht', '-o', 'json')).updated).toBe(1)
    expect(json(await h.run(...german, '-o', 'json')).skipped).toBe(1)
    expect(
      json(await h.run('media', 'show', '/cove.guide', '--culture', DE, '-o', 'json')),
    ).toMatchObject({ alt: 'Die Bucht', culture: DE })

    for (const [args, kind, words] of [
      [['pixel.png', '--name', 'x.png', '--culture', DE], refused, 'does not vary by language'],
      [['pixel.png', '--culture', 'nl-NL'], not_found, 'no language "nl-NL"'],
      [['cove.guide', '--name', 'y.guide', '--focal', '0,0'], refused, 'no focal point'],
      [['pixel.png', '--under', '/Nowhere'], not_found, 'Nowhere'],
      [['pixel.png', '--under', '/hero.png'], refused, 'is a file, not a folder'],
      [['pixel.png', '--name', '../out.png'], usage, "can't be a name"],
      [['nothing.png'], not_found, 'nothing at'],
      [['pixel.png', '--focal', '2,0'], usage, 'from 0 to 1'],
      [['pixel.png', '--without-approval'], usage, '--without-approval has gone'],
    ] as const) {
      h.asked()
      const run = await h.run('media', 'import', ...args)
      expect([run.code, run.err.includes(words)], `${args.join(' ')}: ${run.err}`).toEqual([
        // A name is said by the site, as every request it can't read is.
        words === "can't be a name" ? refused.exitCode : kind.exitCode,
        true,
      ])
      expect(uploads(h.asked()), args.join(' ')).toEqual([])
    }
  }, 120_000)

  test('stopped part-way, it goes on without sending again what arrived', async () => {
    const h = await hostedMedia(cleanup)
    for (const n of [1, 2, 3, 4]) h.put(`files/${n}.txt`, `file ${n}`)
    let sent = 0
    h.state.instead = (_, asked) =>
      asked.startsWith('PUT ') && ++sent > 2 ? new Response('gone', { status: 502 }) : undefined
    const into = ['media', 'import', 'files', '--workspace', 'Files', '-o', 'json']
    const stopped = await h.run(...into)
    expect(stopped.code).toBe(unavailable.exitCode)
    h.state.instead = undefined
    h.asked()
    expect(json(await h.run(...into))).toMatchObject({
      created: 2,
      skipped: 2,
    })
    expect(uploads(h.asked())).toHaveLength(2)
  }, 60_000)

  test('a file over the limit is named, with its other languages, and the rest go on', async () => {
    const h = await hostedMedia(cleanup, { remote: { maxUploadBytes: 1000 } })
    h.put('files/a.guide', 'x'.repeat(1001))
    h.put('files/a.de-DE.guide', 'klein')
    h.put('files/b.txt', 'x'.repeat(1000))
    h.put('files/c.txt', 'c')
    const run = ['media', 'import', 'files', '-o', 'json']
    expect(json(await h.run(...run, '--dry-run')).tooLarge).toEqual(['a.guide', 'a.de-DE.guide'])
    h.asked()
    expect(json(await h.run(...run))).toMatchObject({
      created: 2,
      tooLarge: ['a.guide', 'a.de-DE.guide'],
    })
    expect(uploads(h.asked())).toHaveLength(2)
    // What stands before the site may take less than it does.
    h.put('files/d.txt', 'd')
    h.state.instead = (_, asked) =>
      asked.startsWith('PUT ') ? new Response('<html>', { status: 413 }) : undefined
    const said = await h.run('media', 'import', 'files')
    expect(said.code, said.err).toBe(0)
    expect(said.out).toMatch(/too large\s+d\.txt/)
    expect(said.out).toContain('3 larger than the site takes')
  }, 60_000)

  test.each([
    ['a workflow covers media', { covered: true }],
    ['nothing covers media', {}],
  ] as const)(
    '%s: made in a workspace, and refused in Main',
    async (_, options) => {
      const h = await hostedMedia(cleanup, options)
      h.put('files/trips/lake.txt', 'lake')
      h.put('files/cove.guide', 'cove')
      h.put('files/cove.de-DE.guide', 'bucht')
      h.asked()
      const main = await h.run('media', 'import', 'files', '--workspace', 'main')
      expect(main.code).toBe(usage.exitCode)
      expect(main.err).toContain('Main changes only when a workspace is published.')
      expect(h.asked()).toEqual([])
      const into = ['media', 'import', 'files', '--workspace', 'Photos']
      const done = await h.run(...into)
      expect(done.code, done.err).toBe(0)
      expect(done.out).toContain('In the workspace "Photos"')
      expect(json<{ total: number }>(await h.run('media', 'list', '-o', 'json')).total).toBe(0)
      h.asked()
      expect(json(await h.run(...into, '-o', 'json'))).toMatchObject({ ...NOTHING, skipped: 3 })
      expect(uploads(h.asked())).toEqual([])
    },
    120_000,
  )

  test('a person’s rights and start folder hold', async () => {
    const h = await hostedMedia(cleanup)
    const made = json<{ key: string }>(
      await h.run('media', 'folder', 'new', '/Brand', '-o', 'json'),
    )
    await h.run('media', 'folder', 'new', '/Gallery')
    const token = await h.personAt('brandEditors', made.key)
    h.put('files/sub/a.txt', 'a')
    const hers = (...args: string[]) => h.runAs(token, ['media', 'import', 'files', ...args])
    for (const args of [[], ['--under', '/Gallery'], ['--dry-run']]) {
      h.asked()
      const kind = args[0] === '--under' ? not_found : refused
      expect((await hers(...args)).code, args.join(' ')).toBe(kind.exitCode)
      expect(uploads(h.asked())).toEqual([])
    }
    expect(json(await hers('--under', '/Brand', '-o', 'json'))).toMatchObject({
      created: 1,
      folders: 1,
    })
    h.put('files/other/deep/b.txt', 'b')
    expect(
      json(await hers('--under', '/Brand', '--workspace', 'Hers', '-o', 'json')),
    ).toMatchObject({ created: 1, folders: 2, skipped: 1 })
    // Asked straight, a folder out of reach answers the same whatever is in it.
    const gallery = json<{ key: string }>(
      await h.run('media', 'show', '/Gallery', '-o', 'json'),
    ).key
    h.put('one.txt', 'one')
    await h.run('media', 'import', 'one.txt', '--under', '/Gallery')
    const look = async (name: string, sha256: string) => {
      const answer = await h.route(
        'media-import/file',
        {
          method: 'POST',
          body: JSON.stringify({ parent: gallery, name, fileName: name, size: 3, sha256 }),
        },
        token,
      )
      return [answer.status, await answer.json()]
    }
    const none = await look('none.txt', sha('none'))
    expect(none[0]).toBe(404)
    expect(await look('one.txt', sha('one'))).toEqual(none)
  }, 120_000)

  test('a site taking no changes, or whose content is locked, refuses before anything is sent', async () => {
    const h = await hostedMedia(cleanup, { remote: { access: 'read' } })
    h.put('a.txt', 'a')
    h.asked()
    const read = await h.run('media', 'import', 'a.txt')
    expect(read.code).toBe(refused.exitCode)
    expect(read.err).toContain('CROMBOLO_REMOTE_ACCESS')
    expect(uploads(h.asked())).toEqual([])
    const open = await hostedMedia(cleanup)
    open.put('a.txt', 'a')
    open.s.h.server.config.contentEditing = 'locked'
    const locked = await open.run('media', 'import', 'a.txt')
    expect(locked.code, locked.err).not.toBe(0)
    expect(uploads(open.asked())).toEqual([])
    // Taking files out changes nothing.
    expect((await open.run('media', 'export', '--out', 'out')).code).toBe(0)
  }, 60_000)

  test('asked straight: types, names and bytes the site does not take', async () => {
    const h = await hostedMedia(cleanup)
    const opened = await h.s.h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Files' })
    const { key } = (await opened.json()) as { key: string }
    const headers = { 'crombolo-workspace': key }
    const item = (more: object = {}) => ({
      name: 'a.txt',
      fileName: 'a.txt',
      size: 1,
      sha256: sha('a'),
      ...more,
    })
    const post = async (path: string, body: object) => {
      const answer = await h.route(path, { method: 'POST', headers, body: JSON.stringify(body) })
      return { status: answer.status, body: (await answer.json()) as Record<string, unknown> }
    }
    for (const fileName of ['a.aspx', 'a.ASPX ', 'a.as px', 'web.config'])
      expect((await post('media-import/file', item({ fileName }))).body, fileName).toEqual({
        action: 'unsupported',
      })
    for (const name of ['..', '../a.txt', '/etc/a.txt', 'a\\b.txt', '.env', 'a\u0000.txt', ' ', ''])
      for (const path of ['media-import/file', 'media-import/folder'])
        expect((await post(path, item({ name }))).status, `${path} ${name}`).toBe(400)
    for (const wrong of [
      { size: -1 },
      { size: '1' },
      { sha256: 'x' },
      { focal: '9,9' },
      { alt: 1 },
    ])
      expect((await post('media-import/file', item(wrong))).status, JSON.stringify(wrong)).toBe(400)
    expect((await post('media-import/file', item({ parent: randomUUID() }))).status).toBe(404)

    const send = (sent: object | string, body: string) =>
      h.route('media-import/file', {
        method: 'PUT',
        body,
        headers: {
          ...headers,
          'crombolo-media-item': encodeURIComponent(
            typeof sent === 'string' ? sent : JSON.stringify(sent),
          ),
        },
      })
    const other = await send(item(), 'b')
    expect([other.status, ((await other.json()) as { code: string }).code]).toEqual([
      400,
      'hash-mismatch',
    ])
    expect((await send(item({ size: 2 }), 'a')).status).toBe(400)
    expect((await send('{', 'a')).status).toBe(400)
    expect((await send(item({ size: 1, name: 'big.txt' }), 'x'.repeat(100_001))).status).toBe(413)
    expect((await post('media-items/folders', { path: '/Empty' })).status).toBe(200)
    expect(
      json<{ total: number }>(await h.run('media', 'list', '--workspace', 'Files', '-o', 'json'))
        .total,
    ).toBe(1)
    const taken = await send(item(), 'a')
    expect([taken.status, await taken.json()]).toEqual([
      200,
      { action: 'created', type: 'File', typeKey: expect.any(String) },
    ])
  }, 60_000)

  test('a site that cannot write the file down says so, and it is not passed over', async () => {
    const h = await hostedMedia(cleanup)
    h.put('files/a.txt', 'a')
    expectServerError('not-there')
    const real = process.env.TMPDIR
    let run: Ran
    try {
      h.state.instead = (_, asked) => {
        if (asked.startsWith('PUT ')) process.env.TMPDIR = join(h.dir, 'not-there')
        return undefined
      }
      run = await h.run('media', 'import', 'files')
    } finally {
      if (real === undefined) delete process.env.TMPDIR
      else process.env.TMPDIR = real
    }
    expect(run.code, run.out).not.toBe(0)
    expect(run.out).not.toContain('too large')
    h.state.instead = undefined
    expect(json(await h.run('media', 'import', 'files', '-o', 'json')).created).toBe(1)
  }, 60_000)

  test('an answer sending it to another address is not followed', async () => {
    const h = await hostedMedia(cleanup)
    h.put('a.txt', 'a')
    const reached: string[] = []
    const bucket = Bun.serve({
      port: 0,
      fetch(request) {
        reached.push(request.headers.get('authorization') ?? '')
        return Response.json({ action: 'skipped' })
      },
    })
    cleanup.push(() => bucket.stop(true))
    for (const at of ['POST media-import', 'POST media-import/file', 'PUT media-import/file']) {
      h.state.instead = (_, asked) =>
        asked === at
          ? new Response(null, { status: 307, headers: { location: bucket.url.href } })
          : undefined
      const run = await h.run('media', 'import', 'a.txt')
      expect(run.code, at).toBe(refused.exitCode)
      expect(run.err).toContain('not followed')
    }
    expect(reached).toEqual([])
    rmSync(join(h.dir, 'a.txt'))
  }, 60_000)
})
