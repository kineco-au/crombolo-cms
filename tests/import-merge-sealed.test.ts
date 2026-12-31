/**
 * Story 710: a site file sealed with a passphrase imports into a merge-only Main through the
 * stager as an open one does, its media decrypted; a wrong or missing passphrase is refused as
 * without the stager, before anything is staged; and the passphrase is kept nowhere.
 */
import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { contentImport, importStager } from '@crombolo/cli'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { ContentTypeRepository, WorkspaceRepository } from '@crombolo/data'
import {
  configureLogging,
  exportSite,
  extractTarball,
  type ImportToStage,
  installBundleContent,
  readBundle,
} from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, signedInServer, V1 } from './support/harness.ts'
import { importPublished } from './support/import-published.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const PASSPHRASE = 'tangerine-lighthouse-quietly-917'
const PHOTO = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 7, 1, 0, 3, 5, 8, 13, 21])

const open: Harness[] = []
const dirs: string[] = []
const spies: { mockRestore(): void }[] = []
afterEach(async () => {
  for (const spy of spies.splice(0)) spy.mockRestore()
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  configureLogging({ logsDir: join(process.cwd(), 'logs'), level: 'info', console: false })
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const PAGE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  key: '6f1d3c2a-0167-4a1e-9b2f-1c0d70000001',
  name: 'Page',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`

const temp = (name: string) => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const dir = mkdtempSync(join(process.cwd(), 'output', `${name}-`))
  dirs.push(dir)
  return dir
}

/** A server on a site of its own with the page type, its logs kept in the site at debug. */
async function site(name: string, config: { mainWorkspaceOnly?: boolean } = {}) {
  const root = temp(name)
  mkdirSync(join(root, 'media'), { recursive: true })
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      mediaDir: join(root, 'media'),
      sqliteFile: join(root, 'site.sqlite'),
      logsDir: join(root, 'logs'),
      logLevel: 'debug',
      workspaces: true,
      ...(config.mainWorkspaceOnly ? { mainWorkspaceOnly: true } : {}),
    },
    keepDatabase: false,
  })
  open.push(h)
  return { h, root }
}

/** A site with a published page, Home, and a photo; exported open and sealed. */
async function files() {
  const { h: making } = await site('import-sealed-making')
  const made = await making.post(`${V1}/document`, {
    documentType: {
      id: (await new ContentTypeRepository(making.server.db).byAlias('contentPage'))?.key,
    },
    template: null,
    parent: null,
    values: [{ alias: 'title', culture: null, segment: null, value: 'From the sealed file' }],
    variants: [{ culture: null, segment: null, name: 'Home' }],
  })
  expect(made.status, await made.clone().text()).toBe(201)
  const home = made.headers.get('umb-generated-resource') as string
  const published = await making.put(`${V1}/document/${home}/publish`, {
    publishSchedules: [{ culture: null }],
  })
  expect(published.status, await published.clone().text()).toBe(200)
  const upload = crypto.randomUUID()
  const form = new FormData()
  form.set('Id', upload)
  form.set('File', new File([PHOTO], 'photo.png'))
  expect((await making.call(`${V1}/temporary-file`, { method: 'POST', body: form })).status).toBe(
    201,
  )
  const photo = await making.post(`${V1}/media`, {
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
  expect(photo.status, await photo.clone().text()).toBe(201)
  const photoKey = photo.headers.get('umb-generated-resource') as string
  const media = await making.json<{ values: Array<{ alias: string; value: { src: string } }> }>(
    `${V1}/media/${photoKey}`,
  )
  const src = media.values.find((v) => v.alias === 'umbracoFile')?.value.src as string
  expect(src).toStartWith('/media/')
  const openOut = join(temp('import-sealed-open'), 'site.tgz')
  await exportSite(making.server.db, making.server.config, { out: openOut })
  const sealedOut = join(temp('import-sealed-sealed'), 'site.tgz')
  await exportSite(making.server.db, making.server.config, {
    out: sealedOut,
    sealContent: true,
    passphrase: PASSPHRASE,
  })
  open.splice(open.indexOf(making), 1)
  await making.db.close()
  return { open: openOut, sealed: sealedOut, home, mediaKey: src.replace(/^\/media\//, '') }
}

/** The file imported through the exported stager, as asked, with the passphrase given. */
async function imported(
  h: Harness,
  out: string,
  asked: Parameters<typeof importStager>[1] | undefined,
  passphrase?: string,
) {
  const stager = asked ? importStager(h.server.config, { server: h.server, ...asked }) : undefined
  try {
    return await contentImport(h.server.config, {
      bundle: out,
      publish: true,
      withoutSchema: true,
      withoutFiles: true,
      backupTaken: true,
      ...(passphrase !== undefined ? { passphrase } : {}),
      ...(stager ? { stage: stager.stage } : {}),
      server: h.server,
    })
  } finally {
    await stager?.close()
  }
}

/** What Main holds of the file: its root pages, Home's title, and the photo's bytes. */
async function heldIn(h: Harness, root: string, home: string, mediaKey: string) {
  const roots = (
    await h.json<{ items: Array<{ variants: Array<{ name: string }> }> }>(
      `${V1}/tree/document/root?take=10`,
    )
  ).items.map((item) => item.variants[0]?.name)
  const page = await h.json<{ values: Array<{ alias: string; value: unknown }> }>(
    `${V1}/document/${home}`,
  )
  const onDisk = join(root, 'media', ...mediaKey.split('/'))
  return {
    roots,
    title: page.values.find((v) => v.alias === 'title')?.value,
    photo: existsSync(onDisk) ? [...new Uint8Array(readFileSync(onDisk))] : null,
  }
}

/** Every row of every table, as text. */
async function everyRow(h: Harness): Promise<string> {
  const tables = await h.server.db.q.introspection.getTables()
  const out: string[] = []
  for (const table of tables) {
    if (table.isView) continue
    const name = table.schema ? `${table.schema}.${table.name}` : table.name
    const rows = await h.server.db.q
      .selectFrom(name as never)
      .selectAll()
      .execute()
    out.push(
      `${name}: ${JSON.stringify(rows, (_key, value) =>
        typeof value === 'bigint'
          ? String(value)
          : value instanceof Uint8Array
            ? Buffer.from(value).toString('latin1')
            : value && typeof value === 'object' && value.type === 'Buffer' && value.data
              ? Buffer.from(value.data).toString('latin1')
              : value,
      )}`,
    )
  }
  return out.join('\n')
}

/** Catches what reaches the console, through its methods or written directly. */
function captureConsole(): string[] {
  const lines: string[] = []
  const to = (...args: unknown[]) => {
    lines.push(args.map(String).join(' '))
    return true
  }
  spies.push(
    spyOn(process.stdout, 'write').mockImplementation(to as never),
    spyOn(process.stderr, 'write').mockImplementation(to as never),
    spyOn(console, 'debug').mockImplementation(to),
    spyOn(console, 'info').mockImplementation(to),
    spyOn(console, 'log').mockImplementation(to),
    spyOn(console, 'warn').mockImplementation(to),
    spyOn(console, 'error').mockImplementation(to),
  )
  return lines
}

const logFiles = (root: string) => {
  const dir = join(root, 'logs')
  return existsSync(dir)
    ? readdirSync(dir)
        .map((file) => readFileSync(join(dir, file), 'utf8'))
        .join('\n')
    : ''
}

describe(`a sealed site file into a merge-only Main (story 710, ${dialectUnderTest})`, () => {
  test('staged and merged with its passphrase, its pages and media as the open file’s', async () => {
    const made = await files()
    const plain = await site('import-sealed-plain', { mainWorkspaceOnly: true })
    const fromOpen = await imported(plain.h, made.open, { publishes: true })
    expect(fromOpen.staged?.publishedToMain?.changeId).toBeTruthy()
    const want = await heldIn(plain.h, plain.root, made.home, made.mediaKey)
    expect(want).toEqual({
      roots: expect.arrayContaining(['Home']),
      title: 'From the sealed file',
      photo: [...PHOTO],
    })
    // One Postgres schema serves every site here: the next one starts it afresh.
    open.splice(open.indexOf(plain.h), 1)
    await plain.h.db.close()

    const sealed = await site('import-sealed-into', { mainWorkspaceOnly: true })
    const fromSealed = await imported(sealed.h, made.sealed, { publishes: true }, PASSPHRASE)
    expect(fromSealed.problems).toEqual([])
    const staged = fromSealed.staged as NonNullable<typeof fromSealed.staged>
    expect(staged.notSent).toBeUndefined()
    expect(staged.publishedToMain?.changeId).toBeTruthy()
    expect(await heldIn(sealed.h, sealed.root, made.home, made.mediaKey)).toEqual(want)
  }, 180_000)

  test('left in its workspace, the media it holds there are decrypted', async () => {
    const made = await files()
    const { h, root } = await site('import-sealed-left', { mainWorkspaceOnly: true })
    const result = await imported(h, made.sealed, {}, PASSPHRASE)
    const staged = result.staged as NonNullable<typeof result.staged>
    expect(staged.publishedToMain).toBeUndefined()
    const workspace = await new WorkspaceRepository(h.server.db).byKey(staged.workspace.key)
    expect(workspace?.state).toBe('open')
    const held = join(
      root,
      'media',
      '.staged',
      staged.workspace.key.toLowerCase(),
      ...made.mediaKey.split('/'),
    )
    expect([...new Uint8Array(readFileSync(held))]).toEqual([...PHOTO])
  }, 180_000)

  test('a wrong or missing passphrase is refused as without the stager, nothing staged', async () => {
    const made = await files()
    const { h } = await site('import-sealed-refused', { mainWorkspaceOnly: true })
    const refusal = async (asked: object | undefined, passphrase?: string) => {
      try {
        await imported(h, made.sealed, asked, passphrase)
      } catch (error) {
        return (error as Error).message
      }
      throw new Error('it was not refused')
    }
    for (const passphrase of ['not the passphrase', undefined]) {
      const without = await refusal(undefined, passphrase)
      expect(await refusal({ publishes: true }, passphrase)).toBe(without)
    }
    expect(await refusal({ publishes: true }, 'not the passphrase')).toBe(
      'The passphrase does not open this bundle; nothing was read from it.',
    )
    expect(await refusal({ publishes: true })).toBe(
      'This bundle is encrypted: give the passphrase it was exported with. Nothing was written.',
    )
    const workspaces = await h.server.db.q.selectFrom('workspace').select('id').execute()
    expect(workspaces).toEqual([])
  }, 180_000)

  test('the passphrase is kept nowhere: not in a row, its workspace, change, audit or log', async () => {
    const made = await files()
    const { h, root } = await site('import-sealed-secret', { mainWorkspaceOnly: true })
    const before = await h.server.db.q.selectFrom('audit_entry').select('id').execute()
    const lines = captureConsole()
    let result: Awaited<ReturnType<typeof imported>>
    try {
      result = await imported(h, made.sealed, { publishes: true }, PASSPHRASE)
    } finally {
      for (const spy of spies.splice(0)) spy.mockRestore()
    }
    expect(result.staged?.publishedToMain?.changeId).toBeTruthy()
    const rows = await everyRow(h)
    expect(rows.toLowerCase()).toContain(String(result.staged?.workspace.key).toLowerCase())
    expect(rows.toLowerCase()).toContain(
      String(result.staged?.publishedToMain?.changeId).toLowerCase(),
    )
    const audit = await h.server.db.q.selectFrom('audit_entry').select('id').execute()
    expect(audit.length).toBeGreaterThan(before.length)
    expect(rows).not.toContain(PASSPHRASE)
    expect(lines.join('\n')).not.toContain(PASSPHRASE)
    expect(logFiles(root)).not.toContain(PASSPHRASE)
  }, 180_000)
})

describe('an import read once (story 819)', () => {
  const changedPhoto = (blobs: ReadonlyMap<string, string>, key: string) =>
    writeFileSync(blobs.get(key) as string, new Uint8Array([...PHOTO].reverse()))

  const pagesIn = async (h: Harness) =>
    (await h.json<{ total: number }>(`${V1}/tree/document/root?take=10`)).total

  test('passed along it imports as one read again, and a file changed since is refused', async () => {
    const made = await files()
    const { h, root } = await site('import-once')
    const { db, config } = h.server
    const dir = temp('import-once-bundle')
    await extractTarball(made.open, dir)
    const input = {
      bundle: dir,
      publish: true,
      withoutSchema: true,
      withoutFiles: true,
      backupTaken: true,
    }
    const read = readBundle(dir, config.siteDir)
    const whole = readFileSync(read.blobs.get(made.mediaKey) as string)
    changedPhoto(read.blobs, made.mediaKey)
    const refused = await installBundleContent(
      db,
      config,
      { ...input, read },
      { vouchedBy: 'site' },
    ).catch((error: Error & { problems?: string[] }) => error)
    expect(refused).toBeInstanceOf(Error)
    expect((refused as Error).message).toBe(
      'The bundle is incomplete or damaged; nothing was read from it.',
    )
    expect((refused as { problems?: string[] }).problems?.join()).toContain(
      'integrity does not match the files',
    )
    expect(await pagesIn(h)).toBe(0)
    expect(existsSync(join(root, 'media', ...made.mediaKey.split('/')))).toBe(false)

    writeFileSync(read.blobs.get(made.mediaKey) as string, whole)
    const done = await importPublished(h, { ...input, read }, { vouchedBy: 'site' })
    expect(done.problems).toEqual([])
    expect(await heldIn(h, root, made.home, made.mediaKey)).toEqual({
      roots: ['Home'],
      title: 'From the sealed file',
      photo: [...PHOTO],
    })
  }, 180_000)

  test('a file changed while it is staged is refused, and no workspace is left', async () => {
    const made = await files()
    const { h, root } = await site('import-once-staged', { mainWorkspaceOnly: true })
    const stager = importStager(h.server.config, { server: h.server, publishes: true })
    const staging = (alter: (input: ImportToStage) => ImportToStage) =>
      contentImport(h.server.config, {
        bundle: made.open,
        publish: true,
        withoutSchema: true,
        withoutFiles: true,
        backupTaken: true,
        server: h.server,
        stage: (input) => stager.stage(alter(input)),
      }).then(
        () => 'imported',
        (error: Error) => error.message,
      )
    try {
      expect(
        await staging((input) => {
          changedPhoto(input.opened.loaded?.blobs ?? new Map(), made.mediaKey)
          return input
        }),
      ).toContain('integrity does not match the files')
      // Changed after that check too: what is staged is held to the bytes that were checked.
      expect(
        await staging((input) => {
          const { openBlob } = input.opened
          const other = (key: string, bytes: Uint8Array) =>
            openBlob(key, new Uint8Array([...bytes].reverse()))
          return { ...input, opened: { ...input.opened, openBlob: other } }
        }),
      ).toContain(`media/${made.mediaKey} changed after the bundle was checked`)
    } finally {
      await stager.close()
    }
    const left = await h.server.db.q
      .selectFrom('workspace')
      .select('state')
      .where('state', '=', 'open')
      .execute()
    expect(left).toEqual([])
    expect(await pagesIn(h)).toBe(0)
    const waiting = join(root, 'media', '.staged')
    expect(existsSync(waiting) ? readdirSync(waiting, { recursive: true }) : []).toEqual([])
  }, 180_000)
})
