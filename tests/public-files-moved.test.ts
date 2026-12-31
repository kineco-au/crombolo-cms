/**
 * Story 1221: a change's public files go from one site to another beside it. The bytes are asked for
 * by SHA-256, sent only where they are lacking and kept in the media store from then on, so that any
 * server takes any of the requests; a change is staged once they are all here, or not at all.
 *
 * Two sites can't share a Postgres schema in a test, so the first is done before the next begins.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { type CromboloConfig, packedChange, REMOTE_API_PATH } from '@crombolo/server'
import {
  CHANGE_PUBLIC_FILES,
  loadBundle,
  publicFilesOf,
  writeBundle,
  writeBundlePackage,
} from '@crombolo/transfer'
import { exportSite } from '../packages/server/src/site-file.ts'
import { writeNpmTarball } from '../packages/server/src/tar.ts'
import { dialectUnderTest } from './support/db.ts'
import { type DeployingSite, deployingSite, sha256 } from './support/deploying-site.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
} from './support/harness.ts'
import { untar } from './support/tar.ts'
import { undone } from './support/undone.ts'

setDefaultTimeout(120_000)

const cleanup: Array<() => unknown> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

type Bytes = Uint8Array<ArrayBuffer>
const PNG = [0x89, 0x50, 0x4e, 0x47, 0xff, 0xfe, 0x00, 0x80]
const FIRST: Bytes = new Uint8Array([...PNG, 1])
const SECOND: Bytes = new Uint8Array([...PNG, 2])
const THIRD: Bytes = new Uint8Array([...PNG, 3])
const LOGO = 'images/logo.png'
const NEW = 'files/new.pdf'
const OLD = 'fonts/old.woff2'
const KEPT = 'bundles/crm-1.0.0.tgz'
const API = `${BACKOFFICE}/crombolo/api`

const put = (site: DeployingSite, path: string, bytes: Uint8Array) => {
  const at = join(site.root, 'public', path)
  mkdirSync(dirname(at), { recursive: true })
  writeFileSync(at, bytes)
}
const bytesAt = (site: DeployingSite, path: string) => {
  const at = join(site.root, 'public', path)
  return existsSync(at) ? new Uint8Array(readFileSync(at)) : undefined
}
const remote = (h: Harness, method: string, path: string, body?: Bytes | string, headers = {}) =>
  h.server.fetch(
    new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
      method,
      headers: { cookie: h.cookie(), ...headers },
      ...(body === undefined ? {} : { body }),
    }),
  )
const said = async (answered: Response) =>
  (await answered.json()) as { code?: string; title?: string; detail?: string; items?: string[] }
const change = (h: Harness, bytes: Bytes, query = 'stage=true', as = remote) =>
  as(h, 'PUT', `changes?${query}`, bytes, {
    'content-type': 'application/gzip',
    'crombolo-sha256': sha256(bytes),
  })
const lacking = async (h: Harness, files: unknown) => {
  const answered = await remote(h, 'POST', 'changes/files/lacking', JSON.stringify({ files }), {
    'content-type': 'application/json',
  })
  expect(answered.status, await answered.clone().text()).toBe(200)
  return ((await answered.json()) as { lacking: string[] }).lacking.sort()
}
const send = (h: Harness, bytes: Bytes, sha = sha256(bytes)) =>
  remote(h, 'PUT', `changes/files/${sha}`, bytes)
const open = async (h: Harness) =>
  (await h.json<{ items: Array<{ key: string }> }>(`${API}/workspaces`)).items.filter(
    ({ key }) => key !== 'main',
  ).length
const begun = async (config: Partial<CromboloConfig> = {}) => {
  const site = await deployingSite({ config })
  cleanup.push(() => site.close())
  put(site, LOGO, FIRST)
  put(site, OLD, FIRST)
  return site
}
const limitedTo = (maxUploadBytes: number): Partial<CromboloConfig> => ({
  remote: {
    enabled: true,
    environment: 'production',
    protected: false,
    approvals: false,
    maxUploadBytes,
    access: 'all',
  },
})

/** A workspace's change with a file replaced, one added and one removed, and the same published. */
async function madeThere() {
  const site = await begun()
  const { h } = site
  const made = await h.post(`${API}/workspaces`, { name: 'Pictures' })
  const { key } = (await made.json()) as { key: string }
  const at = (path: string) => `${API}/workspaces/${key}/public-files?path=${path}`
  await site.ok(await h.call(at(LOGO), { method: 'PUT', body: SECOND }))
  await site.ok(await h.call(at(NEW), { method: 'PUT', body: THIRD }))
  await site.ok(await h.call(at(OLD), { method: 'DELETE' }))
  const taken = async (path: string) => {
    const answered = await site.ok(await remote(h, 'GET', path))
    const bytes: Bytes = new Uint8Array(await answered.arrayBuffer())
    expect(answered.headers.get('crombolo-sha256')).toBe(sha256(bytes))
    return bytes
  }
  const waiting = await taken(`workspaces/${key}/change`)
  const file = await taken(`changes/files/${sha256(SECOND)}?workspace=${key}`)
  expect(file).toEqual(SECOND)
  const writer = await signInAsGroup(h, 'admin', 'another@example.com')
  const status = async (as: Harness, path: string) => (await remote(as, 'GET', path)).status
  const asked = {
    unnamed: await status(h, `changes/files/${sha256(SECOND)}`),
    notInIt: await status(h, `changes/files/${sha256(FIRST)}?workspace=${key}`),
    nobody: (
      await h.server.fetch(
        new Request(
          `${ORIGIN}${REMOTE_API_PATH}/environments/production/changes/files/${sha256(SECOND)}?workspace=${key}`,
        ),
      )
    ).status,
    byCookie: (await h.call(`${API}/changes/files/${sha256(SECOND)}?workspace=${key}`)).status,
    byToken: (
      await h.server.fetch(
        new Request(`${ORIGIN}${API}/changes/files/${sha256(SECOND)}?workspace=${key}`, {
          headers: { authorization: `Bearer ${await writer.bearer()}` },
        }),
      )
    ).status,
  }
  const published = await site.ok(
    await site.send('POST', `${site.workspaces}/${key}/publish`, { accept: ['file-removed'] }),
  )
  const { changeId } = (await published.json()) as { changeId: string }
  const recorded = await taken(`changes/${changeId}/bundle`)
  expect(await taken(`changes/files/${sha256(THIRD)}?change=${changeId}`)).toEqual(THIRD)
  const whole = await taken(`changes/${changeId}/bundle?files=true`)
  cleanup.pop()
  await site.close()
  return { waiting, recorded, whole, asked }
}

/** A change of a file of the site's code that isn't text, alone and with its bytes in it (story 1259). */
async function codeMadeThere() {
  const site = await begun()
  const made = await site.h.post(`${API}/workspaces`, { name: 'Code' })
  const { key } = (await made.json()) as { key: string }
  const at = `${API}/workspaces/${key}/site-files?path=${KEPT}`
  await site.ok(await site.h.call(at, { method: 'PUT', body: SECOND }))
  const taken = async (path: string) =>
    new Uint8Array(await (await site.ok(await remote(site.h, 'GET', path))).arrayBuffer())
  expect(await taken(`changes/files/${sha256(SECOND)}?workspace=${key}`)).toEqual(SECOND)
  const out = {
    alone: await taken(`workspaces/${key}/change`),
    whole: await taken(`workspaces/${key}/change?files=true`),
  }
  cleanup.pop()
  await site.close()
  return out
}

const there = await madeThere()
const code = await codeMadeThere()

describe(`public files moved with their change (${dialectUnderTest})`, () => {
  test('a change names them, and has their bytes in it only where it is asked to', () => {
    for (const bytes of [there.waiting, there.recorded]) {
      const files = untar(bytes)
      expect([...files.keys()].filter((path) => path.startsWith('public/'))).toEqual([])
      expect(
        files.get('bundle.json') && new TextDecoder().decode(files.get('bundle.json')),
      ).toContain('"formatVersion": 4')
      expect(
        publicFilesOf(packedChange(bytes)).sort((a, b) => a.path.localeCompare(b.path)),
      ).toEqual([
        { path: `public/${NEW}`, sha256: sha256(THIRD), size: THIRD.length },
        { path: `public/${LOGO}`, sha256: sha256(SECOND), size: SECOND.length },
      ])
    }
    const whole = untar(there.whole)
    expect(whole.get(`public/${sha256(SECOND)}`)).toEqual(SECOND)
    expect(whole.get(`public/${sha256(THIRD)}`)).toEqual(THIRD)
  })

  test('a file is given from a change or a workspace the person may take, and nowhere else', () => {
    expect(there.asked).toEqual({
      unnamed: 400,
      notInIt: 404,
      nobody: 401,
      byCookie: 401,
      byToken: 200,
    })
  })

  test('it is staged once its bytes are here, and only those lacking are asked for', async () => {
    const site = await begun()
    const { h } = site
    const before = await open(h)
    const early = await change(h, there.waiting)
    expect(early.status).toBe(409)
    expect(await said(early)).toMatchObject({
      code: 'files-missing',
      items: expect.arrayContaining([`public/${LOGO}`, `public/${NEW}`]),
    })
    // Asked only what it would do, it needs none of them.
    expect((await change(h, there.waiting, 'check=true')).status).toBe(200)
    expect(await open(h)).toBe(before)

    // One it serves already, whatever it is called here, is kept from then on.
    put(site, 'elsewhere.pdf', THIRD)
    const files = publicFilesOf(packedChange(there.waiting))
    expect(await lacking(h, files)).toEqual([sha256(SECOND)])
    rmSync(join(site.root, 'public', 'elsewhere.pdf'))
    expect(await lacking(h, files)).toEqual([sha256(SECOND)])

    const cut = await send(h, FIRST, sha256(SECOND))
    expect(cut.status).toBe(400)
    expect((await said(cut)).code).toBe('hash-mismatch')
    expect(await lacking(h, files)).toEqual([sha256(SECOND)])
    await site.ok(await send(h, SECOND))
    expect(await lacking(h, files)).toEqual([])

    const staged = await site.ok(await change(h, there.waiting))
    const { workspace } = (await staged.json()) as { workspace: string }
    expect(bytesAt(site, LOGO)).toEqual(FIRST)
    expect(bytesAt(site, NEW)).toBeUndefined()
    const { status, says } = await site.publish(workspace, ['file-removed'])
    expect(status, says).toBe(200)
    expect(bytesAt(site, LOGO)).toEqual(SECOND)
    expect(bytesAt(site, NEW)).toEqual(THIRD)
    expect(bytesAt(site, OLD)).toBeUndefined()
    await undone(site.h, JSON.parse(says).changeId)
    expect(bytesAt(site, LOGO)).toEqual(FIRST)
    expect(bytesAt(site, NEW)).toBeUndefined()
    expect(bytesAt(site, OLD)).toEqual(FIRST)
  })

  test('a published change is applied at once, with its files', async () => {
    const site = await begun()
    await site.ok(await send(site.h, SECOND))
    await site.ok(await send(site.h, THIRD))
    const applied = await change(site.h, there.recorded, 'publish=true&accept=file-removed')
    expect(applied.status, await applied.clone().text()).toBe(200)
    expect(bytesAt(site, LOGO)).toEqual(SECOND)
    expect(bytesAt(site, NEW)).toEqual(THIRD)
    expect(bytesAt(site, OLD)).toBeUndefined()
  })

  test('one with the bytes in it needs none sent, and one whose bytes were changed is refused', async () => {
    const site = await begun()
    const entries = [...untar(there.whole)].map(([path, bytes]) => ({
      path,
      bytes: path.startsWith('public/') ? FIRST : bytes,
    }))
    const changed = await change(site.h, writeNpmTarball(entries))
    expect(changed.status).toBe(400)
    expect((await said(changed)).detail).toContain('are not the ones it names')
    await site.ok(await change(site.h, there.whole))
    expect(await lacking(site.h, publicFilesOf(packedChange(there.whole)))).toEqual([])
  })

  test('a file of the site’s code that isn’t text goes the same way, and is asked for by its path', async () => {
    const site = await begun()
    const early = await change(site.h, code.alone)
    expect(early.status).toBe(409)
    expect(await said(early)).toMatchObject({ code: 'files-missing', items: [`site/${KEPT}`] })
    await site.ok(await change(site.h, code.whole, 'publish=true&accept=file-added'))
    expect(new Uint8Array(readFileSync(join(site.root, KEPT)))).toEqual(SECOND)
    expect(await lacking(site.h, publicFilesOf(packedChange(code.alone)))).toEqual([])
  })

  test('more than the site takes is refused before anything is staged, naming the setting', async () => {
    const site = await begun(limitedTo(4096))
    const { h } = site
    const before = await open(h)
    const large = [{ path: 'public/film.mp4', sha256: sha256(SECOND), size: 5000 }]
    const both = [
      { path: 'public/a.mp4', sha256: sha256(SECOND), size: 3000 },
      { path: 'public/b.mp4', sha256: sha256(THIRD), size: 3000 },
    ]
    for (const files of [large, both]) {
      const answered = await remote(h, 'POST', 'changes/files/lacking', JSON.stringify({ files }), {
        'content-type': 'application/json',
      })
      expect(answered.status).toBe(413)
      expect((await said(answered)).detail).toContain('CROMBOLO_REMOTE_MAX_UPLOAD_GB')
    }
    const sent = await send(h, new Uint8Array(5000))
    expect(sent.status).toBe(413)
    expect((await said(sent)).detail).toContain('CROMBOLO_REMOTE_MAX_UPLOAD_GB')
    expect(await open(h)).toBe(before)
  })

  test('a format this release doesn’t read has a code of its own', async () => {
    const site = await begun()
    const later = writeNpmTarball(
      [...untar(there.waiting)].map(([path, bytes]) => ({
        path,
        bytes:
          path === 'bundle.json'
            ? new TextEncoder().encode(
                new TextDecoder().decode(bytes).replace('"formatVersion": 4', '"formatVersion": 5'),
              )
            : bytes,
      })),
    )
    const answered = await change(site.h, later)
    expect(answered.status).toBe(409)
    expect((await said(answered)).code).toBe('change-format-newer')
    const token = await site.h.bearer()
    const own = await site.h.server.fetch(
      new Request(`${ORIGIN}${API}/changes?stage=true`, {
        method: 'PUT',
        headers: { authorization: `Bearer ${token}`, 'crombolo-sha256': sha256(later) },
        body: later,
      }),
    )
    expect(own.status).toBe(409)
    expect((await said(own)).code).toBe('change-format-newer')
  })

  test('someone who may not apply changes sends none, and discovery says a site takes them', async () => {
    const site = await begun()
    const writer = await signInAsGroup(site.h)
    expect((await send(writer, SECOND)).status).toBe(403)
    expect((await remote(writer, 'POST', 'changes/files/lacking', '{"files":[]}')).status).toBe(403)
    const discovery = await site.h.server.fetch(
      new Request(`${ORIGIN}/.well-known/crombolo-remote`),
    )
    expect(((await discovery.json()) as { capabilities: string[] }).capabilities).toContain(
      CHANGE_PUBLIC_FILES,
    )
  })

  test('the file goes to one server, its change to another, and a third publishes it', async () => {
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    const shared = mkdtempSync(join(process.cwd(), 'output', 'public-moved-'))
    cleanup.push(() => rmSync(shared, { recursive: true, force: true }))
    const site = await begun({ sqliteFile: join(shared, 'site.sqlite') })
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
    await site.ok(await send(one, SECOND))
    await site.ok(await send(two, THIRD))
    const staged = await site.ok(await change(two, there.waiting))
    const { workspace } = (await staged.json()) as { workspace: string }
    await site.ok(
      await three.post(`${API}/workspaces/${workspace}/publish`, { accept: ['file-removed'] }),
    )
    expect(bytesAt(site, LOGO)).toEqual(SECOND)
    expect(bytesAt(site, NEW)).toEqual(THIRD)
  })
})

describe(`an import of a site’s package (${dialectUnderTest})`, () => {
  /** The site's own package as it would be with these files, less one. */
  const packageOf = async (site: DeployingSite) => {
    const out = join(site.root, 'output.tgz')
    put(site, LOGO, SECOND)
    put(site, NEW, THIRD)
    rmSync(join(site.root, 'public', OLD))
    await exportSite(site.h.server.db, site.h.server.config, { out })
    const bytes: Bytes = new Uint8Array(readFileSync(out))
    rmSync(out)
    put(site, LOGO, FIRST)
    put(site, OLD, FIRST)
    rmSync(join(site.root, 'public', NEW))
    return bytes
  }

  test('stages the file it adds, the one it replaces and the one it removes', async () => {
    const site = await begun()
    const bytes = await packageOf(site)
    const { status, body } = await site.apply(bytes, {
      deleteFiles: [{ path: `public/${OLD}`, hash: sha256(FIRST) }],
    })
    expect(status, JSON.stringify(body)).toBe(200)
    expect(body.deletes?.deleted).toEqual([`public/${OLD}`])
    expect(JSON.stringify(body)).not.toContain('left out')
    const key = body.workspace?.key as string
    expect((await site.diff(key)).files.map((f) => f.path).sort()).toEqual([
      `public/${NEW}`,
      `public/${OLD}`,
      `public/${LOGO}`,
    ])
    expect(bytesAt(site, LOGO)).toEqual(FIRST)
    expect(bytesAt(site, NEW)).toBeUndefined()
    const { status: done, says } = await site.publish(key, ['file-removed'])
    expect(done, says).toBe(200)
    expect(bytesAt(site, LOGO)).toEqual(SECOND)
    expect(bytesAt(site, NEW)).toEqual(THIRD)
    expect(bytesAt(site, OLD)).toBeUndefined()
  })

  test('one changed here since it was sent is kept', async () => {
    const site = await begun()
    const bytes = await packageOf(site)
    const { body } = await site.apply(bytes, {
      deleteFiles: [{ path: `public/${OLD}`, hash: sha256(SECOND) }],
    })
    expect(body.deletes).toMatchObject({ deleted: [], kept: [{ why: 'changed' }] })
  })

  test('a hidden file in it is left out by name, and stops nothing', async () => {
    const site = await begun()
    const dir = mkdtempSync(join(process.cwd(), 'output', 'public-hidden-'))
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
    for (const [path, bytes] of untar(await packageOf(site))) {
      mkdirSync(dirname(join(dir, path)), { recursive: true })
      writeFileSync(join(dir, path), bytes)
    }
    const { set } = loadBundle(dir)
    if (!set) throw new Error('The package could not be read.')
    const source = join(dir, 'hidden')
    writeFileSync(source, FIRST)
    const encoder = new TextEncoder()
    const files = writeBundlePackage(
      writeBundle({ ...set, nodes: [] }, new Map(), [], {
        bundleType: 'site',
        public: ['public/.env', 'public/shown.png'].map((path) => ({
          path,
          source,
          size: FIRST.length,
          sha256: sha256(FIRST),
        })),
      }),
      {
        name: 'riverside-site',
        version: '1.0.0',
        id: 'riverside-site',
        label: 'Riverside',
        private: true,
        peerRange: '>=0.0.0',
        bundleType: 'site',
      },
    )
    const { status, body } = await site.apply(
      writeNpmTarball(
        files.map((f) => ({
          path: f.path,
          bytes: f.source ? FIRST : (f.bytes ?? encoder.encode(f.text ?? '')),
        })),
      ),
      { aside: true },
    )
    expect(status, JSON.stringify(body)).toBe(200)
    expect(JSON.stringify(body)).toContain('public/.env')
    const key = body.workspace?.key as string
    expect((await site.diff(key)).files.map((f) => f.path)).toEqual(['public/shown.png'])
    expect((await site.publish(key)).status).toBe(200)
    expect(bytesAt(site, 'shown.png')).toEqual(FIRST)
    expect(bytesAt(site, '.env')).toBeUndefined()
  })
})
