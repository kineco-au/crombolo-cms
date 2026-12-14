/**
 * `crombolo media fetch` (story 108): a site pulled with --lazy-media fetches every file
 * it was left without from its remote, under the sign-in its folder keeps; again, it
 * fetches only what is missing.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { bootstrapDatabase, fileKeychain, writeRemoteMedia } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { discover, RemoteClient, signIn } from '../packages/cli/src/remote/client.ts'
import { pullFile, referencedBlobs } from '../packages/cli/src/remote/transfer.ts'
import { ROOT } from '../scripts/packages.ts'
import { type Harness, signedInServer, V1 } from './support/harness.ts'
import { cli, type LocalSite, localSite } from './support/local-site.ts'
import { SCHEMA_TS } from './support/schema-files.ts'

// Each test runs the CLI in a process of its own, which on a CI runner can take seconds.
setDefaultTimeout(60_000)

const SECURITY = `${V1}/security/back-office`
const BIN = join(ROOT, 'packages/cli/bin/crombolo.ts')

const cleanup: Array<() => Promise<void> | void> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

const temp = (name: string) => {
  const dir = mkdtempSync(join(process.cwd(), 'output', `${name}-`))
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

/** The remote, listening on a port of its own, with one photo in its media. */
async function remote(): Promise<{ h: Harness; origin: string }> {
  const root = temp('media-fetch-remote')
  for (const dir of ['schema', 'components', 'css', 'scripts', 'media'])
    mkdirSync(join(root, dir), { recursive: true })
  writeFileSync(join(root, 'schema', 'schema.ts'), SCHEMA_TS)
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      stylesheetsDir: join(root, 'css'),
      scriptsDir: join(root, 'scripts'),
      mediaDir: join(root, 'media'),
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 3,
      },
    },
  })
  const listening = Bun.serve({ port: 0, fetch: (request) => h.server.fetch(request) })
  cleanup.push(async () => {
    await listening.stop(true)
    await h.db.close()
  })
  const upload = crypto.randomUUID()
  const form = new FormData()
  form.set('Id', upload)
  form.set('File', new File([new Uint8Array([4, 2])], 'photo.png'))
  await h.call(`${V1}/temporary-file`, { method: 'POST', body: form })
  const made = await h.post(`${V1}/media`, {
    mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Image },
    parent: null,
    values: [
      {
        alias: 'umbracoFile',
        culture: null,
        segment: null,
        value: { src: '', temporaryFileId: upload, crops: [], focalPoint: null },
      },
    ],
    variants: [{ culture: null, segment: null, name: 'Photo' }],
  })
  expect(made.status).toBe(201)
  return { h, origin: `http://localhost:${listening.port}` }
}

/** A local site pulled from the remote with --lazy-media: its media listed, none of it here. */
async function lazilyPulled(h: Harness, origin: string, extraKeys: string[] = []) {
  const here = localSite('media-fetch')
  cleanup.push(() => rmSync(here.dir, { recursive: true, force: true }))
  await (await bootstrapDatabase(here.config)).db.close()
  const keychain = fileKeychain(here.credentials)
  const discovery = await discover(origin)
  await signIn(discovery, keychain, {
    clientName: 'crombolo in a test',
    sleep: () => Bun.sleep(5),
    onCode: async (code) => {
      await h.post(`${SECURITY}/device/decide`, { userCode: code, approve: true })
    },
  })
  const out = join(temp('media-fetch-pulled'), 'site.tgz')
  await pullFile(new RemoteClient(discovery, keychain), {
    environment: 'production',
    out,
    media: 'referenced',
    sleep: () => Bun.sleep(5),
  })
  const blobs = await referencedBlobs(out)
  expect(blobs).toHaveLength(1)
  writeRemoteMedia(here.dir, { api: discovery.api, environment: 'production' })
  writeFileSync(
    join(here.dir, '.crombolo', 'remote-media-blobs.json'),
    JSON.stringify([
      ...blobs.map((b) => ({ key: b.key, etag: b.etag })),
      ...extraKeys.map((key) => ({ key, etag: null })),
    ]),
  )
  return { here, key: blobs[0]?.key as string }
}

/** The CLI in the site's folder, without blocking this process: the remote's server runs in it. */
async function fetchMedia(here: LocalSite, ...args: string[]) {
  const proc = Bun.spawn(['bun', BIN, 'media', 'fetch', ...args], {
    cwd: here.dir,
    env: here.env(),
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [out, err] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ])
  return { code: await proc.exited, out, err }
}

const stored = (here: LocalSite, key: string) =>
  existsSync(join(here.config.mediaDir, ...key.split('/')))

describe('media fetch', () => {
  test('fetches every file the site was pulled without, and again fetches nothing new', async () => {
    const { h, origin } = await remote()
    const { here, key } = await lazilyPulled(h, origin)
    expect(stored(here, key)).toBe(false)

    const first = await fetchMedia(here, '-o', 'json')
    expect(first.code, first.err).toBe(0)
    expect(JSON.parse(first.out)).toMatchObject({ fetched: 1, skipped: 0, bytes: 2, failed: [] })
    expect(stored(here, key)).toBe(true)

    const again = await fetchMedia(here)
    expect(again.code, again.err).toBe(0)
    expect(again.out).toContain('0 fetched')
    expect(again.out).toContain('1 already here')
  }, 60_000)

  test('a file the remote cannot give exits with io, naming it, and keeps what it fetched', async () => {
    const { h, origin } = await remote()
    const { here, key } = await lazilyPulled(h, origin, ['missing/nowhere.png'])

    const run = await fetchMedia(here)
    expect(run.code).toBe(ERROR_KINDS.io.exitCode)
    expect(run.err).toContain('1 file(s) could not be fetched.')
    expect(run.err).toContain('missing/nowhere.png')
    expect(run.err).toContain('Run it again to fetch them.')
    expect(stored(here, key)).toBe(true)
  }, 60_000)

  test('a site not pulled with --lazy-media has nothing to fetch', () => {
    const here = localSite('media-fetch-plain')
    cleanup.push(() => rmSync(here.dir, { recursive: true, force: true }))
    const run = cli(here, ['media', 'fetch'])
    expect(run.code).toBe(ERROR_KINDS.not_found.exitCode)
    expect(run.err).toContain('This site was not pulled with --lazy-media')
  })
})
