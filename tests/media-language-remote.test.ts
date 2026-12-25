/**
 * Story 581 over the remote: a pull and a push with every language's file, media fetched by
 * reference, a site too old to hold them, and the live site's item shown by language.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { cpSync, mkdirSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { contentImport } from '@crombolo/cli'
import { currentSchemaState, DocumentRepository } from '@crombolo/data'
import {
  bootstrapDatabase,
  type CromboloConfig,
  loadConfig,
  mediaStoreFor,
  memoryKeychain,
} from '@crombolo/server'
import { discover, RemoteClient, signIn } from '../packages/cli/src/remote/client.ts'
import {
  fetchReferencedMedia,
  pullFile,
  pushSite,
  referencedBlobs,
} from '../packages/cli/src/remote/transfer.ts'
import { dialectUnderTest } from './support/db.ts'
import { ORIGIN, V1 } from './support/harness.ts'
import { DE, EN, picture } from './support/media-languages.ts'
import { type MovingSite, movingSite } from './support/media-moves.ts'

const open: MovingSite[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})
const FILES: Record<string, Uint8Array> = { [EN]: picture(16, 8), [DE]: picture(8, 16) }
const noWait = { sleep: () => Bun.sleep(5) }

/** A live site with a brochure in English and German, and its remote signed in to. */
async function live() {
  const s = await movingSite({ varies: true })
  open.push(s)
  const key = await s.create({ [EN]: 'Hours', [DE]: 'Zeiten' }, [
    await s.file(EN, 'en.png', { body: FILES[EN] as Uint8Array<ArrayBuffer> }),
    await s.file(DE, 'de.png', { body: FILES[DE] as Uint8Array<ArrayBuffer> }),
    ...s.text('altText', { [EN]: 'Open', [DE]: 'Offen' }),
  ])
  const http = ((input: RequestInfo | URL, init?: RequestInit) =>
    s.h.server.fetch(new Request(input, init))) as unknown as typeof fetch
  const keychain = memoryKeychain()
  const discovery = await discover(ORIGIN, http)
  await signIn(discovery, keychain, {
    clientName: 'crombolo in a test',
    http,
    sleep: () => Bun.sleep(5),
    onCode: async (code) => {
      await s.h.post(`${V1}/security/back-office/device/decide`, { userCode: code, approve: true })
    },
  })
  return { s, key, client: new RemoteClient(discovery, keychain, http) }
}

/** A site beside it on SQLite in a file, its types the live site's. */
function beside(s: MovingSite): CromboloConfig {
  const root = mkdtempSync(join(s.root, 'laptop-'))
  for (const dir of ['schema', 'components', 'css', 'scripts', 'media', 'public'])
    mkdirSync(join(root, dir), { recursive: true })
  for (const dir of ['schema', 'components'])
    cpSync(join(s.root, dir), join(root, dir), { recursive: true })
  return loadConfig({
    siteDir: root,
    schemaDir: join(root, 'schema'),
    componentsDir: join(root, 'components'),
    stylesheetsDir: join(root, 'css'),
    scriptsDir: join(root, 'scripts'),
    mediaDir: join(root, 'media'),
    publicDir: join(root, 'public'),
    dialect: 'sqlite',
    sqliteFile: join(root, 'site.sqlite'),
    development: true,
  })
}

const pullInto = async (
  s: MovingSite,
  client: RemoteClient,
  local: CromboloConfig,
  media?: 'referenced',
) => {
  const out = join(mkdtempSync(join(s.root, 'pulled-')), 'site.tgz')
  const pulled = await pullFile(client, {
    environment: 'production',
    out,
    ...(media ? { media } : {}),
    ...noWait,
  })
  const done = await contentImport(local, {
    bundle: out,
    passphrase: pulled.passphrase,
    replace: 'replace',
    backupTaken: true,
  })
  if (!media) expect(done.problems).toEqual([])
  return out
}

const mediaIn = async (db: Awaited<ReturnType<typeof bootstrapDatabase>>['db']) => {
  const { version, revision } = await currentSchemaState(db)
  return new DocumentRepository(db, {
    nodeState: { version, revision },
    nodeId: 'laptop',
    kind: 'media',
  })
}

describe(`media in languages over the remote (${dialectUnderTest})`, () => {
  test('pulled with each language’s file, one changed, and pushed back', async () => {
    const { s, key, client } = await live()
    const before = await s.whole(key)
    const local = beside(s)
    await pullInto(s, client, local)

    const { db } = await bootstrapDatabase(local)
    try {
      const media = await mediaIn(db)
      const doc = await media.byKey(key)
      expect(doc?.languages?.names).toEqual({ [EN]: 'Hours', [DE]: 'Zeiten' })
      const store = await mediaStoreFor(local)
      for (const iso of [EN, DE]) {
        const value = doc?.values.find((v) => v.alias === 'umbracoFile' && v.culture === iso)
        const src = String((value?.value as { src?: string } | undefined)?.src).replace(
          '/media/',
          '',
        )
        expect(Buffer.from((await (await store.get(src))?.bytes()) ?? [])).toEqual(
          Buffer.from(FILES[iso] as Uint8Array),
        )
      }
      await media.update({
        key,
        contentTypeKey: doc?.contentTypeKey as string,
        parentKey: null,
        values: (doc?.values ?? []).map((v) =>
          v.alias === 'altText' && v.culture === DE ? { ...v, value: 'Geöffnet' } : v,
        ),
        variants: [
          { culture: EN, segment: null, name: 'Hours' },
          { culture: DE, segment: null, name: 'Zeiten' },
        ],
      })
    } finally {
      await db.close()
    }
    const pushed = await pushSite(local, client, { environment: 'production', ...noWait })
    expect(pushed.job?.state).toBe('done')
    await s.h.server.poll()
    expect(await s.whole(key)).toEqual({
      ...before,
      values: { ...before.values, [`altText@${DE}`]: 'Geöffnet' },
    })
  }, 60_000)

  test('pulled by reference, each language’s file is fetched, and none twice', async () => {
    const { s, key, client } = await live()
    const local = beside(s)
    const out = await pullInto(s, client, local, 'referenced')
    const blobs = await referencedBlobs(out)
    expect(blobs.map((blob) => blob.culture).sort()).toEqual([DE, EN])
    const store = await mediaStoreFor(local)
    const fetching = { environment: 'production', blobs, store, siteDir: local.siteDir }
    expect(await fetchReferencedMedia(client, fetching)).toMatchObject({ fetched: 2, failed: [] })
    for (const iso of [EN, DE]) {
      const file = await store.get((await s.src(key, iso)).replace('/media/', ''))
      expect(Buffer.from((await file?.bytes()) ?? [])).toEqual(
        Buffer.from(FILES[iso] as Uint8Array),
      )
    }
    expect(await fetchReferencedMedia(client, fetching)).toMatchObject({ fetched: 0, skipped: 2 })
  }, 60_000)

  test('a site from before 0.113.0 is sent nothing', async () => {
    const { s, key, client } = await live()
    const before = await s.held(key)
    const local = beside(s)
    await pullInto(s, client, local)
    const [from] = client.discovery.bundleFormats ?? [1, 11]
    client.discovery.bundleFormats = [from, 10]
    client.discovery.capabilities = client.discovery.capabilities.filter(
      (each) => each !== 'media-languages',
    )
    await expect(pushSite(local, client, { environment: 'production', ...noWait })).rejects.toThrow(
      'writes format 11: upgrade the remote first',
    )
    expect(await s.held(key)).toEqual(before)
  }, 60_000)

  test('a working copy is shown the live item’s languages, and each one’s file', async () => {
    const { s, key } = await live()
    const shown = (await (await s.remote(`published/media/${key}`)).json()) as {
      file: { name: string }
      languages: Array<{ culture: string; name: string; file: { name: string; width: number } }>
      values: Array<{ alias: string; culture: string | null }>
    }
    expect(shown.file.name).toBe('en.png')
    expect(shown.languages.map((l) => [l.culture, l.name, l.file.name, l.file.width])).toEqual([
      [EN, 'Hours', 'en.png', 16],
      [DE, 'Zeiten', 'de.png', 8],
    ])
    const bytes = async (query: string) =>
      Buffer.from(await (await s.remote(`published/media/${key}/file${query}`)).arrayBuffer())
    expect(await bytes('')).toEqual(Buffer.from(FILES[EN] as Uint8Array))
    expect(await bytes('?culture=de-de')).toEqual(Buffer.from(FILES[DE] as Uint8Array))
    expect((await s.remote(`published/media/${key}/file?culture=fr-FR`)).status).toBe(404)
  })
})
