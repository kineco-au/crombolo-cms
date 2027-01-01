/**
 * Story 1139: an undo of an import puts back the files the import wrote, asks of those changed
 * since, and leaves every other file alone. Types made or used since are not retired.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { atStopPoints } from '@crombolo/core'
import { ContentTypeRepository, currentSchemaState } from '@crombolo/data'
import {
  finishReverts,
  installBundleContent,
  revertImport,
  syncSchemaDirectory,
  VERSION,
} from '@crombolo/server'
import {
  type BundleFile,
  type BundlePackageInfo,
  type ContentSet,
  exportBundle,
  type RevertOptions,
  writeBundle,
  writeBundlePackage,
} from '@crombolo/transfer'
import { KEEPING_WORDS } from '../packages/server/src/bundle-install.ts'
import { RUN_BACKUP_DIR } from '../packages/server/src/bundle-sections.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, schemaTs, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(120_000)

const closing: Array<() => Promise<void> | void> = []
let watching: (() => void) | undefined
afterEach(async () => {
  watching?.()
  watching = undefined
  while (closing.length > 0) await closing.pop()?.()
})

const type = (alias: string, more = '', imports = '') =>
  `import { pageType, textstring } from '@crombolo/crombolo/schema'
${imports}
export const ${alias} = pageType({
  name: '${alias}',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' }${more} },
})
`
const TEXTS = `import { dataType } from '@crombolo/crombolo/schema'

export const longText = dataType({ name: 'Long text', editor: 'Umbraco.TextArea' })
`
const EVENT = 'components/content-types/event.type.ts'
const LONG = 'components/data-types/longText.type.ts'
const SETTINGS = 'schema/schema.ts'
const NEWS = 'components/content-types/news.type.ts'

const BEFORE = {
  'schema/schema.ts': SCHEMA_TS,
  'components/content-types/plain.type.ts': type('plain'),
  'components/blog/template.tsx': 'export default () => <p>before</p>\n',
  'components/blog/other.tsx': 'export default () => <p>other</p>\n',
  'css/site.css': 'body { color: red }\n',
  'public/logo.txt': 'before',
}
const IMPORTED: BundleFile[] = [
  { path: 'components/blog/template.tsx', text: 'export default () => <p>imported</p>\n' },
  { path: 'components/blog/card.tsx', text: 'export default () => <p>card</p>\n' },
  { path: 'styles/site.css', text: 'body { color: blue }\n' },
  { path: 'public/logo.txt', text: 'imported' },
]

const hashOf = (text: string) => new Bun.CryptoHasher('sha256').update(text).digest('hex')
const SOURCE: BundlePackageInfo = {
  name: 'source-site',
  version: '1.0.0',
  id: 'source-site',
  label: 'Source',
  peerRange: `^${VERSION}`,
  bundleType: 'site',
  private: true,
}

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'undo-import-files-'))
  closing.push(() => rmSync(root, { recursive: true, force: true }))
  for (const dir of ['scripts', 'media']) mkdirSync(join(root, dir))
  writeFiles(root, BEFORE)
  const h: Harness = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      stylesheetsDir: join(root, 'css'),
      scriptsDir: join(root, 'scripts'),
      publicDir: join(root, 'public'),
      mediaDir: join(root, 'media'),
      development: false,
      schemaWritable: true,
    },
  })
  closing.push(() => h.db.close().catch(() => {}))
  const { db, config } = h.server
  const at = (path: string) => join(root, path)
  const read = (path: string) => (existsSync(at(path)) ? readFileSync(at(path), 'utf8') : null)
  const save = (files: Record<string, string>) => writeFiles(root, files)
  /** The server moves on to the types the database has. */
  const follow = async () => {
    const { version, revision } = await currentSchemaState(db)
    Object.assign(h.server.schema.nodeState, { version, revision })
  }
  /** Types saved since, taken in as a server that runs does. */
  const saveTypes = async (files: Record<string, string>) => {
    save(files)
    const node = { nodeId: config.nodeId, revision: config.schemaRevision }
    const report = await syncSchemaDirectory(db, config, node, { running: true, takeFiles: true })
    expect(report.problems).toEqual([])
    expect(report.action).toBe('applied')
    await follow()
  }
  const take = async (given: BundleFile[]) => {
    // Types come with a version of their own, as a site's file has.
    const files = given.some(({ path }) => path.endsWith('.type.ts'))
      ? [...given, { path: SETTINGS, text: schemaTs('1.1.0') }]
      : given
    const { set } = await exportBundle(db, {
      roots: [],
      asGiven: [],
      descendants: false,
      snapshot: 'published',
      blueprints: false,
      withBlobs: false,
      siteName: 'Source',
      nodeId: 'source',
    })
    const dir = mkdtempSync(join(process.cwd(), 'output', 'undo-import-bundle-'))
    closing.push(() => rmSync(dir, { recursive: true, force: true }))
    const [shared, sections] = [
      files.filter(({ path }) => path.startsWith('public/')),
      files.filter(({ path }) => !path.startsWith('public/')),
    ]
    const publicFiles = shared.map(({ path, text = '' }) => {
      const source = join(dir, `${path.replaceAll('/', '-')}.source`)
      writeFileSync(source, text)
      return { path, source, size: text.length, sha256: hashOf(text) }
    })
    const written = writeBundle(set as ContentSet, undefined, sections, { public: publicFiles })
    for (const one of writeBundlePackage(written, SOURCE)) {
      mkdirSync(join(dir, one.path, '..'), { recursive: true })
      if (one.source) copyFileSync(one.source, join(dir, one.path))
      else writeFileSync(join(dir, one.path), one.bytes ?? (one.text as string))
    }
    for (const { source } of publicFiles) rmSync(source)
    const done = await installBundleContent(
      db,
      config,
      {
        bundle: dir,
        installCode: true,
        replaceFiles: true,
        backupTaken: true,
        firstContent: true,
      },
      { vouchedBy: 'site' },
    )
    expect(done.problems).toEqual([])
    await follow()
    return done.runId as string
  }
  const undo = async (
    of: string,
    answer: Pick<RevertOptions, 'resolutions' | 'resolveAll'> & { changedFiles?: 'skip' } = {},
  ) => {
    const done = await revertImport(
      db,
      config,
      of,
      { ...answer, nodeId: 'test', mayOpen: 'everyone' },
      answer,
    )
    return {
      run: done.runId as string,
      kept: done.files?.filesKept,
      asked: done.check.outstanding.map(({ code, message }) => [code, message]),
      refused: done.runId === undefined,
    }
  }
  const page = async (alias: string) => {
    const key = (await new ContentTypeRepository(db).byAlias(alias))?.key as string
    const made = await h.post(`${V1}/document`, {
      documentType: { id: key },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name: `A ${alias}` }],
    })
    expect(made.status, await made.clone().text()).toBe(201)
  }
  const types = async () =>
    (await new ContentTypeRepository(db).all()).map(({ alias }) => alias).sort()
  return { h, db, config, root, read, save, saveTypes, take, undo, page, types }
}

const CHANGED = 'file-changed-since'

describe(`an undo of an import and the site’s files (${dialectUnderTest}, story 1139)`, () => {
  test('a file saved since and one made since stay, and undoing it puts the import’s back', async () => {
    const s = await site()
    const run = await s.take(IMPORTED)
    s.save({
      'components/blog/other.tsx': 'saved since\n',
      'components/blog/new.tsx': 'made since\n',
      'css/new.css': 'made since\n',
      'public/new.txt': 'made since',
    })
    const since = () => ({
      other: s.read('components/blog/other.tsx'),
      made: ['components/blog/new.tsx', 'css/new.css', 'public/new.txt'].map(s.read),
    })
    const stands = since()
    const files = () =>
      [
        'components/blog/template.tsx',
        'components/blog/card.tsx',
        'css/site.css',
        'public/logo.txt',
      ].map(s.read)
    const imported = files()

    const done = await s.undo(run)
    expect(done.asked).toEqual([])
    expect(since()).toEqual(stands)
    expect(files()).toEqual([
      BEFORE['components/blog/template.tsx'],
      null,
      BEFORE['css/site.css'],
      BEFORE['public/logo.txt'],
    ])
    const again = await s.undo(done.run)
    expect(again.asked).toEqual([])
    expect([files(), since()]).toEqual([imported, stands])
    await s.undo(again.run)
    expect([s.read('components/blog/card.tsx'), since()]).toEqual([null, stands])
  })

  test('one the import wrote that was changed since is asked about, and goes by the answer', async () => {
    const s = await site()
    const run = await s.take(IMPORTED)
    s.save({ 'components/blog/template.tsx': 'mine\n', 'components/blog/card.tsx': 'mine too\n' })
    rmSync(join(s.root, 'css/site.css'))
    const refused = await s.undo(run)
    expect(refused.asked.toSorted()).toEqual([
      [
        CHANGED,
        '"components/blog/card.tsx" came with the import and was changed since; reverting removes it',
      ],
      [
        CHANGED,
        '"components/blog/template.tsx" was changed since the import; reverting puts back the one from before it',
      ],
      [CHANGED, '"stylesheets/site.css" was deleted since the import; reverting puts it back'],
    ])
    expect([refused.refused, s.read('public/logo.txt')]).toEqual([true, 'imported'])

    const done = await s.undo(run, {
      resolutions: {
        'components/blog/card.tsx': 'skip',
        'components/blog/template.tsx': 'discard',
      },
      resolveAll: 'skip',
    })
    expect(done.kept?.toSorted()).toEqual(['components/blog/card.tsx', 'stylesheets/site.css'])
    expect(
      [
        'components/blog/template.tsx',
        'components/blog/card.tsx',
        'css/site.css',
        'public/logo.txt',
      ].map(s.read),
    ).toEqual([BEFORE['components/blog/template.tsx'], 'mine too\n', null, 'before'])

    // Undoing that gives back what it took, and leaves what it left.
    expect((await s.undo(done.run)).asked).toEqual([])
    expect(
      [
        'components/blog/template.tsx',
        'components/blog/card.tsx',
        'css/site.css',
        'public/logo.txt',
      ].map(s.read),
    ).toEqual(['mine\n', 'mine too\n', null, 'imported'])
  })

  test('removing an extension asks nothing, and keeps what was changed since', async () => {
    const s = await site()
    const run = await s.take(IMPORTED)
    s.save({ 'components/blog/template.tsx': 'mine\n' })
    const done = await s.undo(run, { ...KEEPING_WORDS } as never)
    expect(done.kept).toEqual(['components/blog/template.tsx'])
    expect([s.read('components/blog/template.tsx'), s.read('public/logo.txt')]).toEqual([
      'mine\n',
      'before',
    ])
  })

  test('a type made since stays, with its items', async () => {
    const s = await site()
    const run = await s.take([{ path: EVENT, text: type('event') }])
    expect(await s.types()).toContain('event')
    // Saving a type raises the version, which nobody is asked about.
    await s.saveTypes({ [NEWS]: type('news'), [SETTINGS]: schemaTs('1.2.0') })
    await s.page('news')
    const done = await s.undo(run)
    expect([done.asked, done.kept, s.read(SETTINGS)]).toEqual([[], undefined, schemaTs('1.2.0')])
    expect([s.read(NEWS), s.read(EVENT)]).toEqual([type('news'), null])
    expect(await s.types()).toContain('news')
    expect(await s.types()).not.toContain('event')
  })

  test('a type it brought that an item made since uses stays, with what it names', async () => {
    const s = await site()
    const event = type(
      'event',
      ", body: { type: longText, name: 'Body' }",
      "import { longText } from '../data-types/longText.type.ts'\n",
    )
    const run = await s.take([
      { path: EVENT, text: event },
      { path: LONG, text: TEXTS },
      { path: NEWS, text: type('news') },
    ])
    await s.page('event')
    const done = await s.undo(run)
    expect(done.asked).toEqual([])
    expect(done.kept).toEqual([EVENT, LONG])
    expect([s.read(EVENT), s.read(LONG), s.read(NEWS)]).toEqual([event, TEXTS, null])
    expect(await s.types()).toContain('event')
    expect(await s.types()).not.toContain('news')
  })

  test('refused, with nothing changed, where a type made since needs what it takes away', async () => {
    const s = await site()
    const run = await s.take([{ path: LONG, text: TEXTS }, ...IMPORTED])
    const news = type(
      'news',
      ", body: { type: longText, name: 'Body' }",
      "import { longText } from '../data-types/longText.type.ts'\n",
    )
    await s.saveTypes({ [NEWS]: news })
    const refused = await s.undo(run)
    expect(refused.asked.map(([code]) => code)).toEqual(['types-not-taken'])
    expect(refused.asked[0]?.[1]).toContain('news.type.ts')
    expect([s.read(LONG), s.read('public/logo.txt')]).toEqual([TEXTS, 'imported'])
    // Told to leave the one it needs, it goes through.
    const done = await s.undo(run, { resolutions: { [LONG]: 'skip' } })
    expect([done.asked, done.kept]).toEqual([[], [LONG]])
    expect([s.read(LONG), s.read('public/logo.txt')]).toEqual([TEXTS, 'before'])
    expect(await s.types()).toContain('news')
  })

  test('isn’t done while the types can’t be brought in line, and is finished once they can', async () => {
    const s = await site()
    const run = await s.take([{ path: EVENT, text: type('event') }])
    watching = atStopPoints((point) => {
      if (point === 'revert:committed') s.save({ [NEWS]: 'export const news = not a type\n' })
    })
    await expect(s.undo(run)).rejects.toThrow('isn’t finished')
    watching()
    await expect(finishReverts(s.db, s.config)).rejects.toThrow('isn’t finished')
    rmSync(join(s.root, NEWS))
    expect((await finishReverts(s.db, s.config)).map(({ of }) => of)).toEqual([run])
    expect(await s.types()).not.toContain('event')
    expect(await finishReverts(s.db, s.config)).toEqual([])
  })

  test('code changed since is asked about, and other code stays', async () => {
    const s = await site()
    s.save({ 'lib/a.ts': 'before\n', 'lib/b.ts': 'before\n' })
    const run = await s.take([
      { path: 'code/lib/a.ts', text: 'imported\n' },
      { path: 'code/lib/b.ts', text: 'imported\n' },
      { path: 'code/lib/c.ts', text: 'imported\n' },
    ])
    const code = () => ['lib/a.ts', 'lib/b.ts', 'lib/c.ts', 'lib/d.ts'].map(s.read)
    s.save({ 'lib/a.ts': 'mine\n', 'lib/d.ts': 'made since\n' })
    expect((await s.undo(run)).asked).toEqual([
      [
        CHANGED,
        '"lib/a.ts" was changed since the import; reverting puts back the one from before it',
      ],
    ])
    expect(code()).toEqual(['mine\n', 'imported\n', 'imported\n', 'made since\n'])
    const done = await s.undo(run, { resolutions: { 'lib/a.ts': 'skip' } })
    expect(done.kept).toEqual(['lib/a.ts'])
    expect(code()).toEqual(['mine\n', 'before\n', null, 'made since\n'])
    expect((await s.undo(done.run)).asked).toEqual([])
    expect(code()).toEqual(['mine\n', 'imported\n', 'imported\n', 'made since\n'])
  })

  test('a run of an earlier release: what its change holds is told apart, and the rest is asked about', async () => {
    const s = await site()
    const run = await s.take(IMPORTED)
    const noted = join(s.root, RUN_BACKUP_DIR, run, 'written.json')
    expect(existsSync(noted)).toBe(true)
    rmSync(noted)
    s.save({ 'components/blog/other.tsx': 'saved since\n', 'css/site.css': 'mine\n' })
    const refused = await s.undo(run)
    expect(refused.asked.toSorted()).toEqual([
      [
        CHANGED,
        '"public/logo.txt" may have been changed since the import, which doesn’t say how it left it; reverting puts back the one from before it',
      ],
      [
        CHANGED,
        '"stylesheets/site.css" was changed since the import; reverting puts back the one from before it',
      ],
    ])
    await s.undo(run, { resolveAll: 'discard' })
    expect(
      [
        'components/blog/other.tsx',
        'components/blog/card.tsx',
        'css/site.css',
        'public/logo.txt',
      ].map(s.read),
    ).toEqual(['saved since\n', null, BEFORE['css/site.css'], 'before'])
  })
})
