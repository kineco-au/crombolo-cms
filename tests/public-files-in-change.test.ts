/**
 * Story 1221: a workspace holds public files as it holds any other: nothing live changes until its
 * publish, which puts their bytes in `public/`, and its undo puts back what was there.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { dialectUnderTest } from './support/db.ts'
import { type DeployingSite, deployingSite, sha256 } from './support/deploying-site.ts'
import { BACKOFFICE, ORIGIN, signInAsGroup, V1 } from './support/harness.ts'

const PNG = [0x89, 0x50, 0x4e, 0x47, 0xff, 0xfe, 0x00, 0x80]
const FIRST = new Uint8Array([...PNG, 1])
const SECOND = new Uint8Array([...PNG, 2])
const THIRD = new Uint8Array([...PNG, 3])
const LOGO = 'images/logo.png'

let site: DeployingSite
const onDisk = (path: string) => join(site.root, 'public', path)
const put = (path: string, bytes: Uint8Array) => {
  mkdirSync(dirname(onDisk(path)), { recursive: true })
  writeFileSync(onDisk(path), bytes)
}
const bytesAt = (path: string) =>
  existsSync(onDisk(path)) ? new Uint8Array(readFileSync(onDisk(path))) : undefined

beforeAll(async () => {
  site = await deployingSite()
}, 60_000)
afterAll(() => site.close())

const opened = async (name: string) => {
  const made = await site.ok(await site.send('POST', site.workspaces, { name }))
  return ((await made.json()) as { key: string }).key
}
const at = (key: string, path: string) =>
  `${site.workspaces}/${key}/public-files?path=${encodeURIComponent(path)}`
const set = (key: string, path: string, bytes: Uint8Array, declared = sha256(bytes)) =>
  site.h.call(at(key, path), {
    method: 'PUT',
    headers: { 'content-type': 'application/octet-stream', 'crombolo-sha256': declared },
    body: new Blob([bytes as Uint8Array<ArrayBuffer>]),
  })
const remove = (key: string, path: string) => site.h.call(at(key, path), { method: 'DELETE' })
const published = async (key: string, accept: string[] = []) => {
  const answered = await site.send('POST', `${site.workspaces}/${key}/publish`, { accept })
  const body = (await answered.json()) as { changeId: string }
  expect(answered.status, JSON.stringify(body)).toBe(200)
  return body.changeId
}
const undone = async (change: string) => {
  const answered = await site.send(
    'POST',
    `${BACKOFFICE}/crombolo/api/changes/${change}/revert`,
    {},
  )
  expect(answered.status, await answered.clone().text()).toBe(200)
}
const served = async (path: string) => {
  const answered = await site.h.server.fetch(new Request(`${ORIGIN}/${path}`))
  return answered.status === 200 ? new Uint8Array(await answered.arrayBuffer()) : answered.status
}

describe(`public files in a change (${dialectUnderTest})`, () => {
  test('one added, one replaced and one removed go live at the publish and come back at the undo', async () => {
    put(LOGO, FIRST)
    put('fonts/old.woff2', FIRST)
    const key = await opened('Pictures')
    const replaced = await site.ok(await set(key, LOGO, SECOND))
    expect(await replaced.json()).toEqual({ path: LOGO, size: SECOND.length, replaced: true })
    const added = await site.ok(await set(key, 'files/new.pdf', THIRD))
    expect(await added.json()).toEqual({
      path: 'files/new.pdf',
      size: THIRD.length,
      replaced: false,
    })
    await site.ok(await remove(key, 'fonts/old.woff2'))

    expect((await site.diff(key)).files.map((f) => f.path).sort()).toEqual([
      'public/files/new.pdf',
      'public/fonts/old.woff2',
      `public/${LOGO}`,
    ])
    expect(bytesAt(LOGO)).toEqual(FIRST)
    expect(bytesAt('files/new.pdf')).toBeUndefined()
    expect(bytesAt('fonts/old.woff2')).toEqual(FIRST)

    const change = await published(key, ['file-removed'])
    expect(bytesAt(LOGO)).toEqual(SECOND)
    expect(bytesAt('files/new.pdf')).toEqual(THIRD)
    expect(existsSync(onDisk('fonts/old.woff2'))).toBe(false)
    expect(await served(LOGO)).toEqual(SECOND)
    expect(await served('files/new.pdf')).toEqual(THIRD)

    await undone(change)
    expect(bytesAt(LOGO)).toEqual(FIRST)
    expect(existsSync(onDisk('files/new.pdf'))).toBe(false)
    expect(bytesAt('fonts/old.woff2')).toEqual(FIRST)
    expect(await served(LOGO)).toEqual(FIRST)
    expect(readdirSync(onDisk('images'))).toEqual(['logo.png'])
  })

  test('two workspaces that replace one file: the second is asked which to keep', async () => {
    put(LOGO, FIRST)
    const [one, two] = [await opened('One'), await opened('Two')]
    await site.ok(await set(one, LOGO, SECOND))
    await site.ok(await set(two, LOGO, THIRD))
    await published(one)
    const { status, says } = await site.publish(two)
    expect(status, says).toBe(409)
    expect(says).toContain(LOGO)
    expect(bytesAt(LOGO)).toEqual(SECOND)
  })

  test('one changed in Main too is told by its size, and answered with a side alone', async () => {
    put(LOGO, FIRST)
    const key = await opened('Asked')
    const other = await opened('Before it')
    await site.ok(await set(key, LOGO, SECOND))
    await site.ok(await set(other, LOGO, new Uint8Array(2048)))
    await published(other)
    const path = `public/${LOGO}`
    const at = `${site.workspaces}/${key}/changes`
    const asked = await site.ok(await site.send('GET', `${at}/diff?path=${path}`))
    const shown = {
      field: 'File',
      mine: `9 bytes (${sha256(SECOND).slice(0, 8)})`,
      theirs: `2 KB (${sha256(new Uint8Array(2048)).slice(0, 8)})`,
    }
    expect(await asked.json()).toMatchObject({
      code: false,
      changedInMain: true,
      cards: [shown],
      clashes: [shown],
    })
    const written = await site.send('POST', `${at}/update`, {
      path,
      answers: { 'lines:0': { text: 'by hand' } },
    })
    expect(written.status).toBe(400)
    const resolved = { path, text: 'by hand' }
    const asText = await site.send('POST', `${site.workspaces}/${key}/files/resolve`, resolved)
    expect(asText.status).toBe(400)
    await site.ok(await site.send('POST', `${at}/update`, { path, answers: { 'lines:0': 'mine' } }))
    await published(key)
    expect(bytesAt(LOGO)).toEqual(SECOND)
  })

  test('one put there by hand since is a conflict, not written over', async () => {
    put(LOGO, FIRST)
    const key = await opened('By hand')
    await site.ok(await set(key, LOGO, SECOND))
    put(LOGO, THIRD)
    expect((await site.publish(key)).status).toBe(409)
    expect(bytesAt(LOGO)).toEqual(THIRD)
  })

  test('bytes that aren’t the ones described are refused and nothing is held', async () => {
    const key = await opened('Cut short')
    const refused = await set(key, LOGO, SECOND, sha256(THIRD))
    expect(refused.status).toBe(400)
    expect((await site.diff(key)).files).toEqual([])
  })

  test('a file over the limit is refused, naming the setting', async () => {
    const key = await opened('Too large')
    const { remote } = site.h.server.config as { remote: { maxUploadBytes: number } }
    const was = remote.maxUploadBytes
    remote.maxUploadBytes = 4
    try {
      const refused = await set(key, LOGO, SECOND)
      expect(refused.status).toBe(413)
      expect(await refused.text()).toContain('CROMBOLO_REMOTE_MAX_UPLOAD_GB')
      expect((await site.diff(key)).files).toEqual([])
    } finally {
      remote.maxUploadBytes = was
    }
  })

  test.each(['../outside.txt', '/etc/passwd', '.env', 'a/.hidden/b.txt', 'a//b.txt', ''])(
    'a path the site doesn’t serve is refused: %p',
    async (path) => {
      const key = await opened(`Path ${path}`)
      expect((await set(key, path, SECOND)).status).toBe(400)
      expect((await site.diff(key)).files).toEqual([])
    },
  )

  test.each([
    ['a file where a folder goes', 'files/a.txt', 'files/a.txt/b.txt'],
    ['a folder where a file goes', 'files/deep/b.txt', 'files/deep'],
    ['a name that differs only in case', 'files/Case.txt', 'files/case.txt'],
  ])('%s refuses the publish by name, with nothing written', async (name, there, asked) => {
    put(there, FIRST)
    const key = await opened(name)
    await site.ok(await set(key, 'files/beside.txt', SECOND))
    await site.ok(await set(key, asked, SECOND))
    const { status, says } = await site.publish(key)
    expect(status, says).toBe(409)
    expect(says).toContain(asked)
    expect(bytesAt(there)).toEqual(FIRST)
    expect(bytesAt('files/beside.txt')).toBeUndefined()
  })

  test('on the workspace’s own site its files are served, and Main’s at any other', async () => {
    put(LOGO, FIRST)
    put('files/going.txt', FIRST)
    const key = await opened('Looked at')
    await site.ok(await set(key, LOGO, SECOND))
    await site.ok(await set(key, 'files/coming.svg', THIRD))
    await site.ok(await remove(key, 'files/going.txt'))
    const made = await site.ok(await site.send('POST', `${site.workspaces}/${key}/open`, {}))
    const { url } = (await made.json()) as { url: string }
    const wayIn = await site.h.server.fetch(new Request(url))
    const cookie = (wayIn.headers.get('set-cookie') ?? '').split(';')[0] as string
    const look = (path: string) =>
      site.h.server.fetch(new Request(`${new URL(url).origin}/${path}`, { headers: { cookie } }))
    const bytes = async (path: string) => new Uint8Array(await (await look(path)).arrayBuffer())
    expect(await bytes(LOGO)).toEqual(SECOND)
    const coming = await look('files/coming.svg')
    expect(coming.headers.get('content-type')).toContain('image/svg+xml')
    expect(coming.headers.get('content-security-policy')).toBe('sandbox')
    expect(coming.headers.get('cache-control')).toContain('no-store')
    expect(new Uint8Array(await coming.arrayBuffer())).toEqual(THIRD)
    expect((await look('files/going.txt')).status).toBe(404)
    expect(await served(LOGO)).toEqual(FIRST)
    expect(await served('files/coming.svg')).toBe(404)
  })
})

describe(`who may change and publish one (${dialectUnderTest})`, () => {
  test('whoever may change a stylesheet, and nobody else in the workspace', async () => {
    const key = await opened('Shared')
    await site.ok(await set(key, 'files/theirs.txt', SECOND))
    const writer = await signInAsGroup(site.h)
    const { id: userKey } = await writer.json<{ id: string }>(`${V1}/user/current`)
    await site.ok(await site.send('POST', `${site.workspaces}/${key}/members`, { userKey }))
    const refused = [
      await writer.call(at(key, 'files/mine.txt'), {
        method: 'PUT',
        body: new Blob([SECOND as Uint8Array<ArrayBuffer>]),
      }),
      await writer.call(at(key, LOGO), { method: 'DELETE' }),
      await writer.post(`${site.workspaces}/${key}/publish`, {}),
    ]
    for (const answered of refused) {
      expect(answered.status).toBe(403)
      expect(await answered.text()).toContain('public files')
    }
    expect((await site.diff(key)).files.map((f) => f.path)).toEqual(['public/files/theirs.txt'])
    expect(bytesAt('files/theirs.txt')).toBeUndefined()
  })

  test('a workflow that covers code covers them', async () => {
    const covered = async (key: string) =>
      (
        (await (
          await site.ok(await site.send('GET', `${site.workspaces}/${key}/publish`))
        ).json()) as { covered: unknown }
      ).covered
    const key = await opened('Reviewed')
    await site.ok(await set(key, 'files/reviewed.txt', SECOND))
    expect(await covered(key)).toBeFalsy()
    // Its own site: Postgres holds one at a time.
    await site.close()
    site = await deployingSite({
      files: {
        'components/workflows/codeReview.ts': `import { workflow } from '@crombolo/crombolo/schema'

export const codeReview = workflow({
  name: 'Code review',
  appliesTo: { kinds: ['types'] },
  stages: [{ alias: 'review', approvers: ['editor'] }],
})
`,
      },
    })
    const reviewed = await opened('Reviewed')
    await site.ok(await set(reviewed, 'files/reviewed.txt', SECOND))
    expect(await covered(reviewed)).toBeTruthy()
  }, 30_000)
})
