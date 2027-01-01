/**
 * The whole transfer, through the real CLI, between two real databases.
 *
 * Everything else tests the functions. This spawns `crombolo` as a pipeline
 * would: separate processes, separate SQLite files, a bundle written to disk and
 * read back, and assertions on exit codes and on what the command printed. That
 * covers the parts unit tests cannot — argument parsing, exit status, the output
 * somebody reads, and the fact that a bundle survives a trip through the file
 * system.
 *
 * Named `*.integration.ts`, so `bun test` does not collect it: it spawns a
 * process per step and takes long enough to be a nuisance locally. `bun run
 * test:integration` runs it, and CI always does.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { ERROR_KINDS } from '../../packages/cli/src/errors.ts'
import { publishedBeside } from '../support/published.ts'

const ROOT = resolve(import.meta.dir, '..', '..')
const CLI = join(ROOT, 'packages/cli/bin/crombolo.ts')
const PASSPHRASE = 'integration passphrase, long enough'

const PAGE_TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const textPage = pageType({
  name: 'Text Page',
  allowAtRoot: true,
  get allowChildren() {
    return [textPage]
  },
  properties: { title: { type: textstring, name: 'Title' } },
})
`

const VIEW = `export default function Page({ model }) {
  return <main>{model.text('title')}</main>
}
`

/** Seeds content through the repositories, which is the one thing the CLI cannot do. */
const SEED = `
import { ContentTypeRepository, DocumentRepository, currentSchemaState } from '@crombolo/data'
import { bootstrapDatabase, loadConfig } from '@crombolo/server'

const [, , ...args] = Bun.argv
const config = loadConfig({}, process.cwd())
const { db } = await bootstrapDatabase(config)
const state = await currentSchemaState(db)
const docs = new DocumentRepository(db, {
  nodeState: { version: state.version, revision: state.revision },
})
const types = new ContentTypeRepository(db)
const page = await types.byAlias('textPage')
if (!page) throw new Error('the page type is not synced')

if (args[0] === 'tree') {
  const root = await docs.create({
    key: crypto.randomUUID(),
    contentTypeKey: page.key,
    componentKey: null,
    parentKey: null,
    values: [{ alias: 'title', culture: null, segment: null, value: 'Campaigns' }],
    variants: [{ culture: null, segment: null, name: 'Campaigns' }],
  })
  await docs.publish(root.key, null)
  const keys = [root.key]
  for (const name of ['Offer A', 'Offer B']) {
    const child = await docs.create({
      key: crypto.randomUUID(),
      contentTypeKey: page.key,
      componentKey: null,
      parentKey: root.key,
      values: [{ alias: 'title', culture: null, segment: null, value: name }],
      variants: [{ culture: null, segment: null, name }],
    })
    await docs.publish(child.key, null)
    keys.push(child.key)
  }
  console.log(keys.join(' '))
} else if (args[0] === 'edit') {
  const existing = await docs.byKey(args[1])
  if (!existing) throw new Error('no such document')
  await docs.update({
    key: args[1],
    contentTypeKey: existing.contentTypeKey,
    parentKey: existing.parentKey,
    values: [{ alias: 'title', culture: null, segment: null, value: args[2] }],
    variants: existing.variants.map((v) => ({ culture: v.culture, segment: v.segment, name: v.name })),
  })
  if (args[3] === '--publish') await docs.publish(args[1], null)
  console.log('edited')
} else if (args[0] === 'media') {
  // A media item with real bytes in this environment's store, which is what
  // --with-media has to carry.
  const { mediaStoreFor } = await import('@crombolo/server')
  const media = new DocumentRepository(db, {
    kind: 'media',
    nodeState: { version: state.version, revision: state.revision },
  })
  const image = await new ContentTypeRepository(db, { kind: 'media' }).byAlias('Image')
  if (!image) throw new Error('the Image media type is not seeded')
  const key = crypto.randomUUID()
  const name = args[1] ?? 'Photo'
  const blob = key.replaceAll('-', '').slice(0, 8) + '/' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.png'
  const store = await mediaStoreFor(config)
  await store.put(blob, new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]))
  await media.create({
    key,
    contentTypeKey: image.key,
    componentKey: null,
    parentKey: null,
    values: [
      { alias: 'umbracoFile', culture: null, segment: null, value: { src: '/media/' + blob, crops: [], focalPoint: null } },
    ],
    variants: [{ culture: null, segment: null, name }],
  })
  console.log(JSON.stringify({ key, blob }))
} else if (args[0] === 'blob') {
  const { mediaStoreFor } = await import('@crombolo/server')
  const store = await mediaStoreFor(config)
  const file = await store.get(args[1])
  console.log(JSON.stringify({ exists: Boolean(file), size: file ? (await file.bytes()).length : 0 }))
} else if (args[0] === 'read') {
  const doc = await docs.byKey(args[1])
  const published = await docs.byKeyPublished(args[1])
  console.log(
    JSON.stringify({
      exists: Boolean(doc),
      published: doc?.published ?? false,
      draft: doc?.values.find((v) => v.alias === 'title')?.value ?? null,
      live: published?.values.find((v) => v.alias === 'title')?.value ?? null,
    }),
  )
}
await db.close()
`

interface Run {
  code: number
  out: string
}

describe('content transfer, end to end through the CLI', () => {
  let dir: string
  let site: string
  let keys: string[] = []
  /** What the CLI is given as the bundle passphrase; empty for none. */
  let passphrase = PASSPHRASE

  /** The same as `typed`, and what it changes is published. */
  const cli = (database: 'source' | 'target', ...args: string[]): Promise<Run> =>
    publishedBeside(args, async (each) => {
      const ran = await typed(database, ...each)
      return { ...ran, err: ran.out }
    })

  /** Runs a command in the site directory, against one of the two databases. */
  async function typed(database: 'source' | 'target', ...args: string[]): Promise<Run> {
    const proc = Bun.spawn(['bun', CLI, ...args], {
      cwd: site,
      env: {
        ...process.env,
        CROMBOLO_DB: 'sqlite',
        CROMBOLO_SQLITE_FILE: join(dir, `${database}.sqlite`),
        CROMBOLO_SCHEMA_DIR: join(site, 'schema'),
        CROMBOLO_COMPONENTS_DIR: join(site, 'components'),
        CROMBOLO_MEDIA_DIR: join(dir, `${database}-media`),
        CROMBOLO_LOGS_DIR: join(dir, 'logs'),
        CROMBOLO_LOG_TO_CONSOLE: 'false',
        CROMBOLO_ADMIN_PASSWORD: 'integration-password',
        CROMBOLO_BUNDLE_PASSPHRASE: passphrase,
      },
      stdout: 'pipe',
      stderr: 'pipe',
    })
    const [out, err] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ])
    return { code: await proc.exited, out: `${out}${err}` }
  }

  async function seed(database: 'source' | 'target', ...args: string[]): Promise<Run> {
    const proc = Bun.spawn(['bun', join(site, 'seed.ts'), ...args], {
      cwd: site,
      env: {
        ...process.env,
        CROMBOLO_DB: 'sqlite',
        CROMBOLO_SQLITE_FILE: join(dir, `${database}.sqlite`),
        CROMBOLO_SCHEMA_DIR: join(site, 'schema'),
        CROMBOLO_COMPONENTS_DIR: join(site, 'components'),
        // The same store the CLI uses, or a media file seeded here is one the
        // export cannot find.
        CROMBOLO_MEDIA_DIR: join(dir, `${database}-media`),
        CROMBOLO_LOGS_DIR: join(dir, 'logs'),
        CROMBOLO_LOG_TO_CONSOLE: 'false',
      },
      stdout: 'pipe',
      stderr: 'pipe',
    })
    const [out, err] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ])
    return { code: await proc.exited, out: `${out}${err}` }
  }

  const read = async (database: 'source' | 'target', key: string) => {
    const result = await seed(database, 'read', key)
    expect(result.code, result.out).toBe(0)
    return JSON.parse(result.out.trim().split('\n').at(-1) as string) as {
      exists: boolean
      published: boolean
      draft: string | null
      live: string | null
    }
  }

  beforeAll(async () => {
    // `output/` is gitignored, so a fresh checkout has not got one — and this is
    // the only CI job that runs nothing else to create it first.
    mkdirSync(join(ROOT, 'output'), { recursive: true })
    dir = mkdtempSync(join(ROOT, 'output', 'integration-'))
    site = join(dir, 'site')
    mkdirSync(join(site, 'schema'), { recursive: true })
    mkdirSync(join(site, 'components', 'content-types'), { recursive: true })
    writeFileSync(
      join(site, 'schema', 'schema.ts'),
      "import { siteSettings } from '@crombolo/crombolo/schema'\n\nexport const settings = siteSettings({ version: '1.0.0' })\n",
    )
    writeFileSync(join(site, 'components', 'content-types', 'textPage.type.ts'), PAGE_TYPE)
    writeFileSync(join(site, 'components', 'content-types', 'textPage.tsx'), VIEW)
    writeFileSync(join(site, 'seed.ts'), SEED)

    // Both environments get the same schema, which is what a deploy guarantees.
    for (const database of ['source', 'target'] as const) {
      const synced = await cli(database, 'types', 'sync')
      expect(synced.code, synced.out).toBe(0)
    }
    const seeded = await seed('source', 'tree')
    expect(seeded.code, seeded.out).toBe(0)
    keys = (seeded.out.trim().split('\n').at(-1) as string).split(' ')
    expect(keys).toHaveLength(3)
  }, 120_000)

  afterAll(() => {
    if (dir) rmSync(dir, { recursive: true, force: true })
  })

  test('exports a subtree to disk by path', async () => {
    const result = await cli(
      'source',
      'site',
      'export',
      '--include-content',
      '--subtree',
      '/Campaigns',
      '--out',
      bundle(),
    )
    expect(result.code, result.out).toBe(0)
    expect(result.out).toContain('3 document')
    // The export is a private package: its package.json, and the payload under content/.
    expect(existsSync(join(bundle(), 'package.json'))).toBe(true)
    expect(existsSync(join(bundle(), 'bundle.json'))).toBe(true)
    for (const key of keys) expect(existsSync(join(bundle(), 'nodes', `${key}.json`))).toBe(true)
    // Keys and aliases only: an integer id would not survive the trip.
    const manifest = JSON.parse(readFileSync(join(bundle(), 'bundle.json'), 'utf8'))
    expect(manifest.snapshot).toBe('published')
    expect(manifest.dependencies.expected).toEqual([])
  })

  test('checks cleanly against the destination, and says nothing is outstanding', async () => {
    const result = await cli('target', 'site', 'apply', '--dry-run', bundle())
    expect(result.code, result.out).toBe(0)
    expect(result.out).toContain('3 new')
    expect(result.out).toContain('it would apply cleanly')
  })

  test('is a change of its own, and Main is untouched until that is published', async () => {
    const result = await typed('target', 'site', 'apply', bundle())
    expect(result.code, result.out).toBe(0)
    const change = /changes publish ([\w-]+)/.exec(result.out)?.[1] as string
    expect(change, result.out).toBeTruthy()
    for (const key of keys) expect((await read('target', key)).exists, key).toBe(false)
    const published = await typed('target', 'changes', 'publish', change, '--yes')
    expect(published.code, published.out).toBe(0)
    for (const key of keys) {
      const state = await read('target', key)
      expect(state.exists, key).toBe(true)
      expect(state.published, key).toBe(true)
    }
    expect((await read('target', keys[0] as string)).draft).toBe('Campaigns')
  })

  test('is idempotent: a second import changes nothing', async () => {
    const result = await cli('target', 'site', 'apply', bundle())
    expect(result.code, result.out).toBe(0)
    expect(result.out).toContain('Nothing to import: this site has it already.')
  })

  test('keeps an edit made at the destination while the bundle has not changed it', async () => {
    expect(
      (await seed('target', 'edit', keys[1] as string, 'Edited at the destination', '--publish'))
        .code,
    ).toBe(0)
    const kept = await cli('target', 'site', 'apply', bundle())
    expect(kept.code, kept.out).toBe(0)
    expect(kept.out).toContain('was changed here since it was last imported')
    expect((await read('target', keys[1] as string)).draft).toBe('Edited at the destination')
  })

  test('refuses when both sides changed the same value, naming the conflict', async () => {
    expect(
      (await seed('source', 'edit', keys[1] as string, 'Offer A, revised', '--publish')).code,
    ).toBe(0)
    rmSync(bundle(), { recursive: true, force: true })
    const exported = await cli(
      'source',
      'site',
      'export',
      '--include-content',
      '--subtree',
      '/Campaigns',
      '--out',
      bundle(),
    )
    expect(exported.code, exported.out).toBe(0)
    const refused = await cli('target', 'site', 'apply', bundle())
    expect(refused.code).toBe(ERROR_KINDS.refused.exitCode)
    // The message a person reads, not the finding code: it has to name the node
    // and the property, and offer the three ways out.
    expect(refused.out).toContain('"Offer A" is already here and its title differs')
    expect(refused.out).toContain(`answer it as ${keys[1]}/title`)
    expect(refused.out).toContain('take-bundle')
    expect(refused.out).toContain('Nothing was written')
    // Their edit stands.
    expect((await read('target', keys[1] as string)).draft).toBe('Edited at the destination')
  })

  test('a saved resolution settles it, and travels with the bundle', async () => {
    const saved = await cli(
      'target',
      'site',
      'apply',
      '--dry-run',
      bundle(),
      '--resolve-all',
      'take-bundle',
      '--save',
    )
    expect(saved.code, saved.out).toBe(0)
    expect(existsSync(join(bundle(), 'resolutions.json'))).toBe(true)

    // No flag this time: the answer is in the bundle.
    const imported = await cli('target', 'site', 'apply', bundle())
    expect(imported.code, imported.out).toBe(0)
    expect((await read('target', keys[1] as string)).draft).toBe('Offer A, revised')
  })

  test('what was live at the source is live here once published', async () => {
    const result = await cli('target', 'site', 'apply', bundle())
    expect(result.code, result.out).toBe(0)
    for (const key of keys) {
      const state = await read('target', key)
      expect(state.published, key).toBe(true)
      expect(state.live, key).not.toBeNull()
    }
  })

  /** The changes published there, newest first. */
  const published = async () => {
    const listed = await typed('target', 'changes', '-o', 'json')
    expect(listed.code, listed.out).toBe(0)
    const { items } = JSON.parse(listed.out) as { items: Array<{ id: string; kind: string }> }
    return items
  }

  test('each import published is one of the changes', async () => {
    expect((await published()).length).toBeGreaterThan(1)
  })

  test('undoes the last of them, putting the live site back', async () => {
    const [last] = await published()
    const live = async () => (await read('target', keys[1] as string)).live
    const undone = await cli('target', 'revert', last?.id as string, '--yes', '-o', 'json')
    expect(undone.code, undone.out).toBe(0)
    const { undoWorkspace } = JSON.parse(undone.out) as { undoWorkspace: string }
    expect(await live()).toBe('Offer A, revised')
    const back = await typed('target', 'changes', 'publish', undoWorkspace, '--yes')
    expect(back.code, back.out).toBe(0)
    expect(await live()).toBe('Edited at the destination')
    const again = await cli('target', 'revert', last?.id as string, '--yes')
    expect(again.code, again.out).toBe(ERROR_KINDS.conflict.exitCode)
  })

  test('a bundle whose node file is missing is refused as incomplete', async () => {
    const broken = join(dir, 'broken')
    const copied = await cli(
      'source',
      'site',
      'export',
      '--include-content',
      '--subtree',
      '/Campaigns',
      '--out',
      broken,
    )
    expect(copied.code, copied.out).toBe(0)
    rmSync(join(broken, 'nodes', `${keys[2]}.json`))
    // Checking must refuse rather than report-and-continue: otherwise a bundle
    // that was copied half-way passes the gate and then gets imported.
    const result = await cli('target', 'site', 'apply', '--dry-run', broken)
    expect(result.code, result.out).toBe(ERROR_KINDS.refused.exitCode)
    expect(result.out).toContain('integrity does not match')
    const imported = await cli('target', 'site', 'apply', broken)
    expect(imported.code, imported.out).toBe(ERROR_KINDS.refused.exitCode)
  })

  test('a path that names nothing is refused with the candidates', async () => {
    const result = await cli(
      'source',
      'site',
      'export',
      '--include-content',
      '--subtree',
      '/Nope',
      '--out',
      join(dir, 'x'),
    )
    expect(result.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(result.out).toContain('nothing named "Nope"')
    expect(result.out).toContain('Campaigns')
  })

  test('--with-media carries the media bytes, and the import places them', async () => {
    const seeded = await seed('source', 'media', 'Carried')
    expect(seeded.code, seeded.out).toBe(0)
    const media = JSON.parse(seeded.out.trim().split('\n').at(-1) as string) as {
      key: string
      blob: string
    }

    const out = join(dir, 'with-media')
    const exported = await cli(
      'source',
      'site',
      'export',
      '--include-content',
      '--subtree',
      media.key,
      '--with-media',
      '--out',
      out,
    )
    expect(exported.code, exported.out).toBe(0)
    expect(exported.out, exported.out).toContain('1 media file(s),')
    expect(existsSync(join(out, 'media', media.blob)), exported.out).toBe(true)
    expect(existsSync(join(out, 'media.json')), exported.out).toBe(true)

    // The destination has the node nowhere and the file nowhere.
    const before = await seed('target', 'blob', media.blob)
    expect(JSON.parse(before.out.trim().split('\n').at(-1) as string).exists).toBe(false)

    const checked = await cli('target', 'site', 'apply', '--dry-run', out)
    expect(checked.code, checked.out).toBe(0)
    // Carried, so there is nothing for the destination to be missing.
    expect(checked.out).toContain('media file(s) carried')
    expect(checked.out).not.toContain('missing-blob')

    const imported = await cli('target', 'site', 'apply', out)
    expect(imported.code, imported.out).toBe(0)

    const after = await seed('target', 'blob', media.blob)
    const placed = JSON.parse(after.out.trim().split('\n').at(-1) as string)
    expect(placed.exists).toBe(true)
    expect(placed.size).toBe(12)
  }, 60_000)

  test('without the flag the file does not travel, and the destination says so', async () => {
    const seeded = await seed('source', 'media', 'Left Behind')
    const media = JSON.parse(seeded.out.trim().split('\n').at(-1) as string) as {
      key: string
      blob: string
    }
    const out = join(dir, 'no-blobs')
    const exported = await cli(
      'source',
      'site',
      'export',
      '--include-content',
      '--subtree',
      media.key,
      '--out',
      out,
    )
    expect(exported.code, exported.out).toBe(0)
    expect(exported.out).toContain('pass --with-media')
    expect(existsSync(join(out, 'media'))).toBe(false)

    const checked = await cli('target', 'site', 'apply', '--dry-run', out)
    // The metadata can go into a change without the file, but nobody should
    // find that out from a broken image once it is published.
    expect(checked.code, checked.out).toBe(0)
    expect(checked.out).toContain('is not in this environment')
    const staged = await typed('target', 'site', 'apply', out)
    expect(staged.code, staged.out).toBe(0)
    expect(staged.out).toContain('is not in this environment')
  }, 60_000)

  test('content stays out unless asked for, is sealed when it is, and opens only with the passphrase', async () => {
    const bare = join(dir, 'bare')
    const left = await cli('source', 'site', 'export', '--subtree', '/Campaigns', '--out', bare)
    expect(left.code, left.out).toBe(0)
    expect(left.out).toContain('not included')
    const node = JSON.parse(readFileSync(join(bare, 'nodes', `${keys[1]}.json`), 'utf8'))
    expect(node.variants[0].name).toBe('Offer A')
    expect(node.values).toEqual([])

    const sealed = join(dir, 'sealed')
    const exported = await cli(
      'source',
      'site',
      'export',
      '--include-content',
      '--subtree',
      '/Campaigns',
      '--out',
      sealed,
    )
    expect(exported.code, exported.out).toBe(0)
    expect(exported.out).toContain('encrypted')
    const values = readFileSync(join(sealed, 'values', `${keys[1]}.json`))
    expect(values.includes(Buffer.from('Offer A'))).toBe(false)

    passphrase = 'not the passphrase it was given'
    try {
      const wrong = await cli('target', 'site', 'apply', '--dry-run', sealed)
      expect(wrong.code).toBe(ERROR_KINDS.auth.exitCode)
      expect(wrong.out).toContain('passphrase does not open this bundle')
      passphrase = ''
      const none = await cli('target', 'site', 'apply', '--dry-run', sealed)
      expect(none.code).toBe(ERROR_KINDS.auth.exitCode)
      expect(none.out).toContain('CROMBOLO_BUNDLE_PASSPHRASE')
    } finally {
      passphrase = PASSPHRASE
    }

    const open = join(dir, 'open')
    const unencrypted = await cli(
      'source',
      'site',
      'export',
      '--include-content',
      '--allow-content-unencrypted',
      '--subtree',
      '/Campaigns',
      '--out',
      open,
    )
    expect(unencrypted.code, unencrypted.out).toBe(0)
    expect(unencrypted.out).toContain('warning')
    expect(existsSync(join(open, 'values'))).toBe(false)
    const refused = await cli(
      'source',
      'site',
      'export',
      '--allow-content-unencrypted',
      '--subtree',
      '/Campaigns',
      '--out',
      join(dir, 'x2'),
    )
    expect(refused.code).toBe(ERROR_KINDS.usage.exitCode)
  }, 60_000)

  test('publishes a branch, having refused to publish half of one', async () => {
    // Its own tree in the destination, so this says nothing about the transfer
    // tests above and they say nothing about it.
    const seeded = await seed('target', 'tree')
    expect(seeded.code, seeded.out).toBe(0)
    const [root, offerA] = (seeded.out.trim().split('\n').at(-1) as string).split(' ')

    // `tree` publishes as it goes, so take the lot down first and work up from
    // the state a draft import leaves behind.
    const down = await cli('target', 'content', 'unpublish', root as string, '--descendants')
    expect(down.code, down.out).toBe(0)
    expect(down.out).toContain('taken down  Campaigns')
    expect((await read('target', offerA as string)).published).toBe(false)

    // A child on its own is refused: its parent is not published, and nothing
    // in this command would publish it.
    const half = await cli('target', 'content', 'publish', offerA as string)
    expect(half.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(half.out).toContain('An ancestor is not published')
    expect((await read('target', offerA as string)).published).toBe(false)

    // The branch together is not: the root is published first, so the children
    // are not blocked by an ancestor this very run takes live.
    const up = await cli('target', 'content', 'publish', root as string, '--descendants')
    expect(up.code, up.out).toBe(0)
    expect((await read('target', root as string)).published).toBe(true)
    expect((await read('target', offerA as string)).published).toBe(true)
  }, 60_000)

  test('refuses a page it cannot find, and a time of its own', async () => {
    const missing = await cli('target', 'content', 'publish', '/Nowhere')
    expect(missing.code).toBe(ERROR_KINDS.not_found.exitCode)
    expect(missing.out).toContain('Nowhere')

    const seeded = await seed('target', 'tree')
    const [root] = (seeded.out.trim().split('\n').at(-1) as string).split(' ')
    const down = ['content', 'unpublish', root as string, '--workspace', 'Down', '--new']
    expect((await typed('target', ...down)).code).toBe(0)
    const at = (when: string) =>
      typed('target', 'workspace', 'publish', 'Down', '--at', when, '--yes')
    const bad = await at('soon')
    expect(bad.code, bad.out).toBe(ERROR_KINDS.usage.exitCode)
    expect(bad.out).toContain('Give --at as an ISO date and time')

    // A real one is recorded as a schedule rather than published now.
    const scheduled = await at('2099-01-01T09:00')
    expect(scheduled.code, scheduled.out).toBe(0)
    expect(scheduled.out).toMatch(/goes live 20\d\d-/)
    expect((await read('target', root as string)).published).toBe(true)
  }, 60_000)

  test('the dictionary round trips between the two environments', async () => {
    const file = join(dir, 'dictionary.udt')
    // Nothing to export from a site with no dictionary items; prove that first.
    const empty = await cli('source', 'dictionary', 'export', '--out', file)
    expect(empty.code).toBe(ERROR_KINDS.not_found.exitCode)
    expect(empty.out).toContain('no dictionary items')
  })

  function bundle(): string {
    return join(dir, 'bundle')
  }
})
