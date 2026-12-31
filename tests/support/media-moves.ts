/** Media with a file in each language moved from one site to another, each way there is (story 581). */
import { expect } from 'bun:test'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { NodeRepository, WorkspaceRepository } from '@crombolo/data'
import {
  exportSite,
  extractTarball,
  installBundleContent,
  MediaFileStore,
  mediaStoreFor,
  writeNpmTarball,
} from '@crombolo/server'
import {
  type BundleFile,
  type ContentSet,
  exportBundle,
  loadBundle,
  writeBundle,
  writeBundlePackage,
} from '@crombolo/transfer'
import { REMOTE_API_PATH } from '../../packages/server/src/remote.ts'
import { openStaged } from '../../packages/server/src/staged-media.ts'
import { BACKOFFICE, giveAdminsInstallCode, ORIGIN } from './harness.ts'
import { type BrochureType, type MediaLanguageSite, mediaLanguageSite } from './media-languages.ts'

export const FROM_SITE = `${BACKOFFICE}/crombolo/api/changes/from-site`

type Languages = NonNullable<Parameters<typeof mediaLanguageSite>[0]>['languages']

export async function movingSite(type: BrochureType, languages?: Languages) {
  const s = await mediaLanguageSite({
    type,
    whole: true,
    ...(languages === undefined ? {} : { languages }),
  })
  await giveAdminsInstallCode(s.h)
  const config = s.h.server.config
  const temp = (name: string) => mkdtempSync(join(s.root, `${name}-`))
  const files = async () => new MediaFileStore(await mediaStoreFor(config))
  const hash = async (src: string, workspace?: string) => {
    const waiting = workspace
      ? await openStaged(await mediaStoreFor(config), workspace, src.replace(/^\/media\//, ''))
      : undefined
    const file = waiting ?? (src ? await (await files()).open(src) : undefined)
    return file ? Bun.hash(await file.bytes()).toString(16) : 'gone'
  }
  /** An item by language: its names, words and what each file holds. */
  const whole = async (key: string, workspace?: string) => {
    const { names, values } = await s.held(key, workspace ? { workspace } : {})
    const out: Record<string, unknown> = {}
    for (const [alias, value] of Object.entries(values)) {
      const src = (value as { src?: string } | null)?.src
      out[alias] =
        src === undefined ? value : { ...(value as object), src: await hash(src, workspace) }
    }
    return { names, values: out }
  }
  /** Its media alone as a bundle's files, `change` having the set first. */
  const mediaBundle = async (
    keys: readonly string[],
    change: (set: ContentSet) => ContentSet = (set) => set,
    without: readonly string[] = [],
  ): Promise<BundleFile[]> => {
    const nodes = new NodeRepository(s.db)
    const roots = await nodes.byKeys([...keys])
    const { set, blobKeys } = await exportBundle(s.db, {
      roots,
      asGiven: [...keys],
      descendants: true,
      snapshot: 'drafts',
      blueprints: false,
      withBlobs: true,
      siteName: 'Source',
      nodeId: 'source',
    })
    const store = await mediaStoreFor(config)
    const blobs = new Map<string, Uint8Array>()
    for (const key of blobKeys) {
      const file = without.includes(key) ? undefined : await store.get(key)
      if (file) blobs.set(key, await file.bytes())
    }
    const changed = change(set)
    const listed = new Set(changed.manifest.blobs.map((blob) => blob.key))
    for (const key of blobs.keys()) if (!listed.has(key)) blobs.delete(key)
    return writeBundlePackage(writeBundle(changed, blobs, [], { bundleType: 'site' }), {
      name: 'media-moved',
      version: '1.0.0',
      id: 'media-moved',
      label: 'Media moved',
      private: true,
      peerRange: '*',
      bundleType: 'site',
    })
  }
  const written = (bundle: readonly BundleFile[]) => {
    const dir = temp('bundle')
    for (const file of bundle) {
      mkdirSync(dirname(join(dir, file.path)), { recursive: true })
      writeFileSync(
        join(dir, file.path),
        file.source ? readFileSync(file.source) : (file.bytes ?? file.text ?? ''),
      )
    }
    return dir
  }
  const packed = (dir: string) => {
    const paths = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((path) =>
      statSync(join(dir, path)).isFile(),
    )
    return writeNpmTarball(
      paths.map((path) => ({
        path: relative(dir, join(dir, path)),
        bytes: readFileSync(join(dir, path)),
      })),
    )
  }
  const siteFile = async (options: Partial<Parameters<typeof exportSite>[2]> = {}) => {
    const out = join(temp('out'), 'site.tgz')
    await exportSite(s.db, config, { out, media: true, ...options })
    return out
  }
  const unpacked = async (file: string) => {
    const dir = temp('unpacked')
    await extractTarball(file, dir)
    return dir
  }
  const bring = async (
    bundle: string,
    options: Partial<Parameters<typeof installBundleContent>[2]> = {},
  ) => {
    const result = await installBundleContent(s.db, config, {
      bundle,
      backupTaken: true,
      ...options,
    })
    await s.h.server.poll()
    return result
  }
  const sent = (bytes: Uint8Array) => ({
    method: 'PUT',
    body: bytes as BodyInit,
    headers: {
      'content-type': 'application/gzip',
      'crombolo-sha256': new Bun.CryptoHasher('sha256').update(bytes).digest('hex'),
    },
  })
  /** A site file staged into a workspace, as `changes stage` does. */
  const stage = async (dir: string, query = 'source=there&into=Spring&base=now') => {
    const init = sent(packed(dir))
    const response = await s.h.server.fetch(
      new Request(`${ORIGIN}${FROM_SITE}?${query}`, {
        ...init,
        headers: { ...init.headers, authorization: `Bearer ${await s.h.bearer()}` },
      }),
    )
    return {
      status: response.status,
      body: (await response.json()) as {
        workspace: string | null
        conflicts: Array<{ says: string }>
        pages: Array<{ key: string; action: string }>
        kept?: Array<{ key: string }>
      },
    }
  }
  const remote = (path: string, init: RequestInit = {}) =>
    s.h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        ...init,
        headers: { cookie: s.h.cookie(), ...(init.headers as Record<string, string>) },
      }),
    )
  /** The last change made here, packed as one site sends another. */
  const lastChange = async () => {
    const { items } = (await (await remote('changes')).json()) as { items: Array<{ id: string }> }
    const response = await remote(`changes/${items[0]?.id}/bundle`)
    expect(response.status, await response.clone().text()).toBe(200)
    return new Uint8Array(await response.arrayBuffer())
  }
  const publish = async (workspace: string) =>
    s.done(await s.send('POST', `${BACKOFFICE}/crombolo/api/workspaces/${workspace}/publish`, {}))
  /** A change applied here, which makes one that waits, and that published. */
  const take = async (change: Uint8Array, query = '') => {
    const answer = await remote(`changes${query}`, sent(change))
    const { workspace } = (await answer.clone().json()) as { workspace?: string | null }
    if (answer.ok && workspace) await publish(workspace)
    return answer
  }
  /** A staged workspace opened to work in. */
  const editable = async (workspace: string) => {
    const workspaces = new WorkspaceRepository(s.db)
    const found = await workspaces.byKey(workspace)
    await workspaces.setStaged(found?.id as number, found?.stagedChanges ?? [], false)
  }
  return {
    ...s,
    editable,
    config,
    whole,
    hash,
    mediaBundle,
    written,
    siteFile,
    unpacked,
    bring,
    stage,
    remote,
    lastChange,
    take,
    publish,
    manifest: (dir: string) => loadBundle(dir).set?.manifest,
  }
}

export type MovingSite = Awaited<ReturnType<typeof movingSite>>
export type { MediaLanguageSite }
