/**
 * Story 1259: a change holds the files of the site's own code that aren't text by their bytes, as it
 * holds a public file, from an import or by hand, and publishes and undoes them.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { heldAsBytes, publicLine } from '@crombolo/core'
import { SiteFileRepository } from '@crombolo/data'
import { saidOfCode } from '../packages/server/src/held-code.ts'
import { putFiles } from '../packages/server/src/main-files.ts'
import { lockedAs, tarballsNamed } from '../packages/server/src/package-trial.ts'
import { mergeTextTaking } from '../packages/server/src/workspace-schema.ts'
import { dialectUnderTest } from './support/db.ts'
import { type DeployingSite, deployingSite, deployment, sha256 } from './support/deploying-site.ts'
import { BACKOFFICE, signInAsGroup, V1 } from './support/harness.ts'

const bytesOf = (n: number, size = 5) =>
  new Uint8Array([0x1f, 0x8b, 0xff, 0xfe, ...Array(size - 4).fill(n)])
const [FIRST, SECOND, THIRD] = [bytesOf(1), bytesOf(2), bytesOf(3)] as const
const lineOf = (bytes: Uint8Array) => publicLine({ sha256: sha256(bytes), size: bytes.length })
const JSON_HERE = '{ "name": "site", "crombolo": { "code": ["src/**"] } }\n'

describe('what a file of the site’s code is held as', () => {
  const dir = mkdtempSync(join(tmpdir(), 'held-code-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  const said = (content: string | Uint8Array) => {
    writeFileSync(join(dir, 'a'), content)
    return saidOfCode(join(dir, 'a'))
  }

  test('its text, or the line that names its bytes', () => {
    expect(said('héllo\n')).toBe('héllo\n')
    expect(said('')).toBe('')
    expect(said(FIRST)).toBe(lineOf(FIRST))
    expect(heldAsBytes('site/src/a', said(FIRST))).toBe(true)
  })

  test('a text that reads as such a line is held by its own bytes', () => {
    const text = lineOf(FIRST)
    expect(said(text)).toBe(lineOf(new TextEncoder().encode(text)))
    expect(said(`${text}more\n`)).toBe(`${text}more\n`)
  })

  test('two sides are never joined by line where one is bytes', () => {
    const [text, line] = ['a\nb\n', lineOf(FIRST)]
    expect(mergeTextTaking(text, line, `${text}c\n`, 'mine')).toBe(line)
    expect(mergeTextTaking(text, line, `${text}c\n`, 'theirs')).toBe(`${text}c\n`)
    expect(mergeTextTaking(text, line, text, 'theirs')).toBe(line)
    expect(mergeTextTaking(line, line, text, 'mine')).toBe(text)
  })

  test.each<[string, string, string | undefined]>([
    ['kept here', 'bundles/a-1.0.0.tgz', 'sha512-a=='],
    ['kept above, of a scope', '../../bundles/b-1.0.0.tgz', 'sha512-b=='],
    ['one it doesn’t name', 'bundles/c.tgz', undefined],
  ])('what a lockfile says of a package: %s', (_, path, integrity) => {
    const lock = `{
  "packages": {
    "a": ["a@bundles/a-1.0.0.tgz", {}, "sha512-a=="],
    "@x/b": ["@x/b@../../bundles/b-1.0.0.tgz", { "dependencies": { "a": "1" } }, "sha512-b=="],
    "c": ["c@1.0.0", "", {}, "sha512-c=="],
  }
}`
    expect(lockedAs(lock, path)).toBe(integrity)
    expect(lockedAs(null, path)).toBeUndefined()
  })

  test('only packages kept as files are named', () => {
    const json = { dependencies: { a: 'file:./bundles/a.tgz', b: 'file:../b', c: '1.0.0' } }
    expect(tarballsNamed(JSON.stringify(json))).toEqual(['bundles/a.tgz'])
  })
})

describe(`code that isn’t text in a change (${dialectUnderTest})`, () => {
  let site: DeployingSite
  beforeAll(async () => {
    site = await deployingSite({ files: { 'package.json': JSON_HERE } })
  }, 60_000)
  afterAll(() => site.close())

  const at = (path: string) => join(site.root, path)
  const bytesAt = (path: string) =>
    existsSync(at(path)) ? new Uint8Array(readFileSync(at(path))) : undefined
  const write = (path: string, bytes: Uint8Array | string) => {
    mkdirSync(dirname(at(path)), { recursive: true })
    writeFileSync(at(path), bytes)
  }
  const opened = async (name: string) => {
    const made = await site.ok(await site.send('POST', site.workspaces, { name }))
    return ((await made.json()) as { key: string }).key
  }
  const asked = (key: string, path: string) =>
    `${site.workspaces}/${key}/site-files?path=${encodeURIComponent(path)}`
  const set = (key: string, path: string, bytes: Uint8Array | string, as = site.h) =>
    as.call(asked(key, path), { method: 'PUT', body: Buffer.from(bytes) })
  const remove = (key: string, path: string) => site.h.call(asked(key, path), { method: 'DELETE' })
  const held = async (key: string) =>
    (await site.diff(key)).files.map(({ path }) => path.replace(/^site\//, '')).sort()
  const published = async (key: string) => {
    const { status, says } = await site.publish(key, ['file-removed'])
    expect(status, says).toBe(200)
    return (JSON.parse(says) as { changeId: string }).changeId
  }
  const undo = async (id: string) =>
    site.ok(await site.send('POST', `${BACKOFFICE}/crombolo/api/changes/${id}/revert`, {}))
  const imported = async (workspace: string, code: Record<string, Uint8Array>) => {
    const packed = await deployment(site.h, (files, _set, bytes) => {
      files.set('code/package.json', JSON_HERE)
      for (const [path, one] of Object.entries(code)) bytes.set(`code/${path}`, one)
    })
    const { status, body } = await site.apply(packed, { workspace, aside: true })
    expect(status, JSON.stringify(body)).toBe(200)
    expect((body as { notStaged?: string[] }).notStaged).toEqual([])
    return body.workspace?.key as string
  }

  test('an import stages one added and one replaced, and leaves none out nor takes one away', async () => {
    const first = await imported('Began', { 'src/a.bin': FIRST, 'src/b.bin': FIRST })
    expect(await held(first)).toEqual(['src/a.bin', 'src/b.bin'])
    await published(first)
    const next = await imported('Next', { 'src/a.bin': SECOND, 'src/c.bin': THIRD })
    expect(await held(next)).toEqual(['src/a.bin', 'src/c.bin'])
    expect(bytesAt('src/a.bin')).toEqual(FIRST)
    const change = await published(next)
    const now = () => ['src/a.bin', 'src/b.bin', 'src/c.bin'].map(bytesAt)
    expect(now()).toEqual([SECOND, FIRST, THIRD])
    await undo(change)
    expect(now()).toEqual([FIRST, FIRST, undefined])
  }, 60_000)

  test('text in one change and not in the next, and the other way about', async () => {
    write('src/turns', 'words\nmore words\n')
    chmodSync(at('src/turns'), 0o755)
    const one = await opened('To bytes')
    const put = await site.ok(await set(one, 'src/turns', FIRST))
    expect(await put.json()).toEqual({
      path: 'src/turns',
      size: FIRST.length,
      replaced: true,
      takesEffect: 'at publish',
    })
    const toBytes = await published(one)
    expect(bytesAt('src/turns')).toEqual(FIRST)
    expect(statSync(at('src/turns')).mode & 0o777).toBe(0o755)
    const two = await opened('To words')
    await site.ok(await set(two, 'src/turns', 'other words\n'))
    const toWords = await published(two)
    expect(site.text('src/turns')).toBe('other words\n')
    await undo(toWords)
    expect(bytesAt('src/turns')).toEqual(FIRST)
    await undo(toBytes)
    expect(site.text('src/turns')).toBe('words\nmore words\n')
  })

  test('a text that reads as a line naming bytes stays that text, and none is taken as text', async () => {
    const line = lineOf(THIRD)
    const key = await opened('A line')
    await site.ok(await set(key, 'src/line.txt', line))
    const typed = await site.send('PUT', `${site.workspaces}/${key}/site-files`, {
      path: 'src/typed.txt',
      text: line,
    })
    expect(typed.status).toBe(400)
    await published(key)
    expect(site.text('src/line.txt')).toBe(line)
  })

  test('two workspaces that replace one: the second is asked, and keeps a side whole', async () => {
    write('src/both.bin', FIRST)
    const [one, two] = [await opened('One'), await opened('Two')]
    await site.ok(await set(one, 'src/both.bin', SECOND))
    await site.ok(await set(two, 'src/both.bin', THIRD))
    await published(one)
    const refused = await site.publish(two)
    expect(refused.status, refused.says).toBe(409)
    expect(refused.says).toContain('src/both.bin')
    const answer = (body: Record<string, unknown>) =>
      site.send('POST', `${site.workspaces}/${two}/files/resolve`, {
        path: 'site/src/both.bin',
        ...body,
      })
    const typed = await answer({ text: 'by hand' })
    expect(typed.status).toBe(400)
    expect(await typed.text()).toContain('isn’t text')
    await site.ok(await answer({ side: 'mine' }))
    await published(two)
    expect(bytesAt('src/both.bin')).toEqual(THIRD)
  })

  test('who may put one is who may change the site’s code, at a path that is its code', async () => {
    const key = await opened('Who')
    const editor = await signInAsGroup(site.h, 'editor')
    const { id: userKey } = await editor.json<{ id: string }>(`${V1}/user/current`)
    await site.ok(await site.send('POST', `${site.workspaces}/${key}/members`, { userKey }))
    expect((await set(key, 'src/who.bin', FIRST, editor)).status).toBe(403)
    expect((await set(key, 'elsewhere/who.bin', FIRST)).status).toBe(400)
    expect((await set(key, 'src/.env', FIRST)).status).toBe(400)
    expect((await remove(key, 'src/never.bin')).status).toBe(404)
    const declared = await site.h.call(asked(key, 'src/who.bin'), {
      method: 'PUT',
      headers: { 'crombolo-sha256': sha256(SECOND) },
      body: Buffer.from(FIRST),
    })
    expect(declared.status).toBe(400)
    expect(await held(key)).toEqual([])
  })

  test('the site keeps none on its list of files, so a server with older files records nothing', async () => {
    const key = await opened('Listed')
    await site.ok(await set(key, 'src/listed.bin', FIRST))
    await published(key)
    const listed = [...(await new SiteFileRepository(site.h.server.db).list()).keys()]
    expect(listed.filter((path) => path.startsWith('site/'))).toEqual([])
  })

  test('a stopped server’s file is put in place by the next, from where the bytes are kept', async () => {
    const root = mkdtempSync(join(tmpdir(), 'stopped-'))
    const dirs = { siteDir: root, schemaDir: join(root, 'schema'), componentsDir: join(root, 'c') }
    const files = [{ key: 'site/src/a.bin', before: null, after: lineOf(SECOND) }]
    const place = async (_: unknown, target: string) => {
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, SECOND)
    }
    await putFiles(dirs, { files }, async () => ({ place }) as never)
    expect(new Uint8Array(readFileSync(join(root, 'src/a.bin')))).toEqual(SECOND)
    rmSync(root, { recursive: true, force: true })
  })
})
