/** Story 1074: what a command writes in many steps goes on though a type is saved beside it. */
import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { systemActor } from '@crombolo/content'
import { ObjectTypes } from '@crombolo/core'
import { currentSchemaState, type Db, NodeRepository } from '@crombolo/data'
import {
  createMediaImport,
  type ImportFile,
  importSchema,
  MediaFileStore,
  mediaStoreFor,
  siteDocumentOperations,
  siteElementOperations,
  siteMediaOperations,
} from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { commandActor } from '../packages/cli/src/support/acting.ts'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { mediaLanguageSite, picture } from './support/media-languages.ts'
import { hostedMedia, MEDIA_TRANSFER_TYPES } from './support/media-transfer.ts'
import { schemaTs } from './support/schema-files.ts'
import { typesSavedAt } from './support/types-meanwhile.ts'

setDefaultTimeout(120_000)

type Site = Awaited<ReturnType<typeof mediaLanguageSite>>

/** Two media types for one kind of file: one for the top, the other, which Folder takes, for folders. */
const TWO_TYPES = {
  'components/data-types/planFile.type.ts': `import { dataType } from '@crombolo/crombolo/schema'

export const planFile = dataType({
  name: 'Plan file',
  editor: 'Umbraco.UploadField',
  editorUi: 'Umb.PropertyEditorUi.UploadField',
  config: { fileExtensions: ['plan'] },
})
`,
  ...Object.fromEntries(
    [
      ['sitePlan', 'Site plan', true],
      ['umbracoMediaArticle', 'Filed plan', false],
    ].map(([alias, name, top]) => [
      `components/media-types/${alias}.type.ts`,
      `import { mediaType } from '@crombolo/crombolo/schema'
import { planFile } from '../data-types/planFile.type.ts'

export const ${alias} = mediaType({
  name: '${name}',
  allowAtRoot: ${top},
  properties: { umbracoFile: { type: planFile, name: 'File' } },
})
`,
    ]),
  ),
}

let version = 1
/** Gives the page type `plain` a field more, as types published or deployed do: the site's version goes up. */
const saveAType = async (s: Site) => {
  version += 1
  const file = join(s.root, 'components/content-types/plain.type.ts')
  writeFileSync(join(s.root, 'schema/schema.ts'), schemaTs(`${version}.0.0`))
  writeFileSync(
    file,
    readFileSync(file, 'utf8').replace(
      '  properties: {',
      `  properties: {\n    more${version}: { type: textstring, name: 'More ${version}' },`,
    ),
  )
  const { db, config, schema } = s.h.server
  await importSchema(db, config, schema)
  expect((await currentSchemaState(db)).version).toBe(`${version}.0.0`)
  expect(schema.nodeState.version).toBe(`${version}.0.0`)
}

describe(`an import of media in this folder (${dialectUnderTest}, story 1074)`, () => {
  let s: Site
  let db: Db
  beforeAll(async () => {
    s = await mediaLanguageSite({
      type: { varies: false },
      whole: true,
      files: {
        ...MEDIA_TRANSFER_TYPES,
        ...TWO_TYPES,
        'components/content-types/note.type.ts': `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const note = blockType({
  name: 'Note',
  allowInLibrary: true,
  properties: { text: { type: textstring, name: 'Text' } },
})
`,
      },
    })
    db = s.h.server.db
  })
  afterAll(() => s.close())

  /** As `media import` makes it. */
  const importing = async () => {
    const { config } = s.h.server
    const site = createMediaImport(
      {
        db,
        media: await siteMediaOperations(db, config, { asked: true }),
        files: new MediaFileStore(await mediaStoreFor(config)),
        anyPlace: true,
      },
      commandActor(),
    )
    const { parent } = await site.begin({ name: 'photos' })
    return (name: string, bytes: Uint8Array<ArrayBuffer>, more: Partial<ImportFile> = {}) =>
      site.file(
        { parent, name, fileName: name, shown: name, size: bytes.length, culture: null, ...more },
        async () => new Bun.CryptoHasher('sha256').update(bytes).digest('hex'),
        new Blob([bytes]),
      )
  }
  const guide = () => new TextEncoder().encode(crypto.randomUUID())
  test('goes on where a type was saved between two of its files', async () => {
    const file = await importing()
    expect((await file('one.png', picture(2, 2))).action).toBe('created')
    await saveAType(s)
    expect((await file('two.png', picture(3, 2))).action).toBe('created')
    // One here already, saved with other words.
    await saveAType(s)
    expect((await file('one.png', picture(2, 2), { alt: 'Dawn' })).action).toBe('updated')
  })

  test('goes on where one is saved as a file goes in', async () => {
    const file = await importing()
    expect((await file('three.png', picture(4, 2))).action).toBe('created')
    const { answer } = await typesSavedAt(
      db,
      s.h.server.schema.nodeState,
      [MediaFileStore.prototype, 'saveTemporary'],
      () => file('four.png', picture(5, 2)),
    )
    expect(answer.action).toBe('created')
  })

  const refusal = (done: Promise<unknown>) =>
    done.then(
      (answer) => JSON.stringify(answer),
      (error: Error) => error.message,
    )
  const REFUSED =
    'was not imported. The media type "Guide", which others like it were made as, was changed or removed while the import ran.'

  test('says on a dry run the types it then makes the files as (story 1128)', async () => {
    const { config } = s.h.server
    const site = createMediaImport(
      {
        db,
        media: await siteMediaOperations(db, config, { asked: true }),
        files: new MediaFileStore(await mediaStoreFor(config)),
        anyPlace: true,
      },
      commandActor(),
    )
    const run = async (dryRun: boolean) => {
      const said: string[] = []
      const file = async (into: { parent: string | null; below?: true }, shown: string) => {
        const bytes = new TextEncoder().encode(shown)
        const name = shown.split('/').at(-1) as string
        const asked = { ...into, name, fileName: name, shown, size: bytes.length, culture: null }
        const { action, type } = await site.file(
          { ...asked, dryRun },
          async () => new Bun.CryptoHasher('sha256').update(bytes).digest('hex'),
          new Blob([bytes]),
        )
        said.push(`${shown} ${action} ${type}`)
      }
      const folder = async (into: { parent: string | null; below?: true }, name: string) => {
        const { key } = await site.folder({ ...into, name, shown: name, dryRun })
        return key === null ? { parent: into.parent, below: true as const } : { parent: key }
      }
      await file({ parent: null }, 'a.plan')
      const sub = await folder({ parent: null }, 'plans')
      await file(sub, 'plans/b.plan')
      await file(await folder(sub, 'deep'), 'plans/deep/c.plan')
      return said
    }
    const dry = await run(true)
    expect(dry).toEqual([
      'a.plan created Site plan',
      'plans/b.plan created Filed plan',
      'plans/deep/c.plan created Filed plan',
    ])
    expect(await run(false)).toEqual(dry)
  })

  test('refuses by name a file whose type was changed so that it takes it no more', async () => {
    const file = await importing()
    expect((await file('first.guide', guide())).action).toBe('created')
    const kind = join(s.root, 'components/data-types/guideFile.type.ts')
    const was = readFileSync(kind, 'utf8')
    writeFileSync(kind, was.replace("['guide']", "['map']"))
    await saveAType(s)
    expect(await refusal(file('second.guide', guide()))).toBe(`second.guide ${REFUSED}`)
    expect((await file('third.png', picture(6, 2))).action).toBe('created')
    writeFileSync(kind, was)
    await saveAType(s)
    expect((await file('second.guide', guide())).action).toBe('created')
  })

  test('goes on where the type was only given another name', async () => {
    const file = await importing()
    expect((await file('old.guide', guide())).action).toBe('created')
    const type = join(s.root, 'components/media-types/guide.type.ts')
    const was = readFileSync(type, 'utf8')
    writeFileSync(type, was.replace("name: 'Guide'", "name: 'Map'"))
    await saveAType(s)
    expect(await file('new.guide', guide())).toMatchObject({ action: 'created', type: 'Map' })
    writeFileSync(type, was)
    await saveAType(s)
  })

  test('refuses by name a file whose type was removed', async () => {
    const file = await importing()
    const made = await file('kept.guide', guide())
    expect(made.action).toBe('created')
    const nodes = new NodeRepository(db)
    for (const name of ['first', 'second', 'old', 'new', 'kept'])
      for (const { key } of await nodes.childrenNamed(-1, [ObjectTypes.Media], `${name}.guide`)) {
        await s.done(await s.h.put(`${V1}/media/${key}/move-to-recycle-bin`, {}))
        await s.done(await s.h.del(`${V1}/recycle-bin/media/${key}`))
      }
    rmSync(join(s.root, 'components/media-types/guide.type.ts'))
    await saveAType(s)
    expect(await refusal(file('late.guide', guide()))).toBe(`late.guide ${REFUSED}`)
    expect((await file('last.png', picture(7, 2))).action).toBe('created')
  })

  test('so do the pages and Library items a script writes one after another', async () => {
    const { config } = s.h.server
    const { operations } = await siteDocumentOperations(db, config)
    const elements = await siteElementOperations(db, config)
    // The site's own code writes to Main; a person at the command line names a workspace.
    const script = systemActor('script')
    const make = async (name: string) => {
      const key = crypto.randomUUID()
      const made = await operations.create(script, {
        key,
        contentTypeKey: await s.typeKey('plain'),
        parentKey: null,
        values: [],
        variants: [{ culture: null, segment: null, name }],
      })
      return made.ok ? key : made.reason
    }
    const first = await make('First')
    await saveAType(s)
    const second = await make('Second')
    expect((await operations.publish(script, first, { cultures: null })).ok).toBe(true)
    expect(await new NodeRepository(db).byKey(second)).toBeDefined()
    const block = async (name: string) =>
      elements.create(script, {
        key: crypto.randomUUID(),
        contentTypeKey: await s.typeKey('note'),
        parentKey: null,
        values: [],
        variants: [{ culture: null, segment: null, name }],
      })
    expect(await block('Note')).toMatchObject({ ok: true })
  })
})

describe(`an import of media into a hosted site (${dialectUnderTest}, story 1074)`, () => {
  const cleanup: Array<() => Promise<unknown> | unknown> = []
  afterEach(async () => {
    while (cleanup.length > 0) await cleanup.pop()?.()
  })

  test('says on a dry run the types it then makes the files as (story 1128)', async () => {
    const h = await hostedMedia(cleanup, { files: TWO_TYPES })
    for (const path of ['a.plan', 'sub/b.plan', 'sub/deep/c.plan']) h.put(`plans/${path}`, path)
    h.put('kept/Kept/a.plan', 'a')
    expect((await h.run('media', 'import', 'kept')).code).toBe(0)
    const said = async (...args: string[]) => {
      const done = await h.run('media', 'import', 'plans', ...args)
      expect(done.code, done.err).toBe(0)
      return Object.fromEntries(
        [...done.out.matchAll(/(\S+\.plan) {2}\((.*)\)/g)].map(([, path, type]) => [path, type]),
      )
    }
    for (const [where, top] of [
      [['--under', '/Kept'], 'Filed plan'],
      [['--workspace', 'Plans'], 'Site plan'],
      [[], 'Site plan'],
    ] as const) {
      const dry = await said(...where, '--dry-run')
      expect(dry).toEqual({
        'a.plan': top,
        'sub/b.plan': 'Filed plan',
        'sub/deep/c.plan': 'Filed plan',
      })
      expect(await said(...where)).toEqual(dry)
    }
  })

  test('goes on though a type is saved between and as its files arrive', async () => {
    const h = await hostedMedia(cleanup)
    for (const n of [1, 2, 3, 4]) h.put(`photos/${n}.png`, picture(n, 2))
    let puts = 0
    h.state.instead = async (_, asked) => {
      if (asked.startsWith('PUT ')) {
        puts += 1
        await saveAType(h.s)
      }
      return undefined
    }
    const done = await h.run('media', 'import', 'photos', '-o', 'json')
    expect(done.code, done.err).toBe(0)
    expect(JSON.parse(done.out)).toMatchObject({ created: 4 })
    expect(puts).toBe(4)
  })

  test('refuses by name a file whose type was changed meanwhile', async () => {
    const h = await hostedMedia(cleanup)
    for (const name of ['a', 'b', 'c']) h.put(`photos/${name}.guide`, name)
    const kind = join(h.s.root, 'components/data-types/guideFile.type.ts')
    h.state.instead = async (request, asked) => {
      if (asked.startsWith('PUT ')) {
        const answered = await h.s.h.server.fetch(request)
        writeFileSync(kind, readFileSync(kind, 'utf8').replace("['guide']", "['map']"))
        await saveAType(h.s)
        return answered
      }
      return undefined
    }
    const done = await h.run('media', 'import', 'photos')
    expect(done.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(done.err).toContain('b.guide was not imported. The media type "Guide"')
  })
})
