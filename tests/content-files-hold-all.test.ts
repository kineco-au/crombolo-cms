/** Story 983: a site written out as content files holds all it was made from, or says what it doesn't. */
import { afterAll, afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  type BlockData,
  type BlockValue,
  type DocumentValue,
  ObjectTypes,
  SYSTEM_MEDIA_TYPE_KEYS,
  typeTemplateKey,
} from '@crombolo/core'
import {
  asMainWriter,
  type ContentKind,
  ContentTypeRepository,
  DocumentRepository,
  FolderRepository,
  NodeRepository,
} from '@crombolo/data'
import { definitionPlaces, loadSchemaDirectory } from '@crombolo/schema'
import {
  type CromboloConfig,
  compileSeed,
  exportSeed,
  installBundleContent,
} from '@crombolo/server'
import { writeSeedPackage } from '../packages/cli/src/support/seed.ts'
import { beside, dropBesides } from './support/beside.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, signedInServer } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(60_000)
const [EN, FR] = ['en-US', 'fr-FR']
const from = "from '@crombolo/crombolo/schema'"
const TYPES = {
  'schema/schema.ts': SCHEMA_TS,
  'schema/languages.ts': `import { language } ${from}

export const enUS = language({ iso: 'en-US', name: 'English', default: true })

export const frFR = language({ iso: 'fr-FR', name: 'French' })
`,
  'components/content-types/card.type.ts': `import { blockType, textstring } ${from}

export const card = blockType({
  name: 'Card',
  allowInLibrary: true,
  variesByCulture: true,
  properties: {
    heading: { type: textstring, name: 'Heading', variesByCulture: true },
    colour: { type: textstring, name: 'Colour' },
  },
})
`,
  'components/data-types/cards.type.ts': `import { dataType } ${from}
import { card } from '../content-types/card.type.ts'

export const cards = dataType({
  name: 'Cards',
  editor: 'Umbraco.BlockList',
  blocks: [{ element: card, settings: card }],
})
`,
  'components/content-types/plain.type.ts': `import { pageType, textstring } ${from}
import { cards } from '../data-types/cards.type.ts'

export const plain = pageType({
  name: 'Plain',
  allowAtRoot: true,
  variesByCulture: true,
  variesBySegment: true,
  properties: {
    title: { type: textstring, name: 'Title', variesByCulture: true, variesBySegment: true },
    cards: { type: cards, name: 'Cards' },
  },
})
`,
  'components/content-types/plain.tsx': 'export default () => <main />\n',
}

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

afterAll(dropBesides, 120_000)

const site = () => beside(started, open.length)
async function started() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const temp = () => {
    const dir = mkdtempSync(join(process.cwd(), 'output', 'content-files-'))
    dirs.push(dir)
    return dir
  }
  const root = temp()
  writeFiles(root, TYPES)
  mkdirSync(join(root, 'media'))
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
    } as Partial<CromboloConfig>,
  })
  open.push(h)
  const db = h.server.db
  const repo = (kind: ContentKind) =>
    new DocumentRepository(db, { kind, nodeState: h.server.schema.nodeState })
  const writing = <T>(work: () => Promise<T>) =>
    asMainWriter({ goesAhead: true, silent: true, since: new Date() }, work)
  const typeKey = async (alias: string) =>
    (await new ContentTypeRepository(db).byAlias(alias))?.key as string
  const nodes = new NodeRepository(db)
  /** Writes the whole site out, to this folder or another site's. */
  const writeOut = async (to = root) => {
    rmSync(join(to, 'content'), { recursive: true, force: true })
    const at = { schemaDir: join(to, 'schema'), componentsDir: join(to, 'components') }
    return exportSeed(db, to, {
      pages: (await nodes.children(-1, ObjectTypes.Document, 0, 100)).items,
      library: true,
      media: true,
      typescript: definitionPlaces(
        loadSchemaDirectory(at.schemaDir, { componentsDir: at.componentsDir }),
        at,
      ),
    })
  }
  const apply = async () => {
    const build = await compileSeed(db, h.server.config)
    expect(build.findings).toEqual([])
    const bundle = temp()
    writeSeedPackage(build, bundle)
    const result = await installBundleContent(db, h.server.config, {
      bundle,
      withoutSchema: true,
      withoutFiles: true,
      backupTaken: true,
      publish: true,
    })
    expect([result.problems, result.check.outstanding.map((f) => f.message)]).toEqual([[], []])
    return result
  }
  return {
    h,
    db,
    root,
    writeOut,
    apply,
    read: (path: string) => readFileSync(join(root, 'content', path), 'utf8'),
    page: async (values: Array<Partial<DocumentValue> & { alias: string }>) => {
      const type = await typeKey('plain')
      return writing(async () => {
        const { key } = await repo('document').create({
          key: crypto.randomUUID(),
          contentTypeKey: type,
          componentKey: typeTemplateKey(type),
          parentKey: null,
          values: values.map((v) => ({ culture: null, segment: null, value: null, ...v })),
          variants: [EN, FR].map((culture) => ({
            culture: culture as string,
            segment: null,
            name: `Page ${culture}`,
          })),
        })
        await repo('document').publish(key, null)
        return key
      })
    },
    values: async (key: string) => (await repo('document').byKey(key))?.values ?? [],
    folder: (name: string, parentKey: string | null = null, sortOrder?: number) =>
      writing(async () => {
        const made = await new FolderRepository(
          db,
          ObjectTypes.ElementContainer,
          ObjectTypes.Element,
        ).create({ name, parentKey })
        if (sortOrder !== undefined)
          await db.q
            .updateTable('node')
            .set({ sort_order: sortOrder })
            .where('unique_id', '=', made.key)
            .execute()
        return made.key
      }),
    mediaFolder: (name: string, parentKey: string | null = null) =>
      writing(
        async () =>
          (
            await repo('media').create({
              key: crypto.randomUUID(),
              contentTypeKey: SYSTEM_MEDIA_TYPE_KEYS.Folder,
              componentKey: null,
              parentKey,
              values: [],
              variants: [{ culture: null, segment: null, name }],
            })
          ).key,
      ),
    typeKey,
    /** What stands below the top of a tree, in its order: names and keys. */
    listed: async (type: string) =>
      (await nodes.children(-1, type, 0, 100)).items.map((n) => [n.text, n.key]),
  }
}
type Site = Awaited<ReturnType<typeof site>>

/** Applied to itself it is unchanged, and to a site with nothing in it, `held` is the same there. */
async function comesBack(s: Site, held: (s: Site) => Promise<unknown>) {
  const was = await held(s)
  await s.writeOut()
  const same = await s.apply()
  expect(same.check.counts).toMatchObject({ create: 0, update: 0 })
  expect(await held(s)).toEqual(was)
  const other = await site()
  await s.writeOut(other.root)
  await other.apply()
  expect(await held(other)).toEqual(was)
  expect((await other.apply()).check.counts).toMatchObject({ create: 0, update: 0 })
}

const [ONE, TWO, SET] = [
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333',
] as const
/** A shared list of two cards, with text in each language. */
const cards = (card: string, expose?: unknown[]) => ({
  layout: {
    'Umbraco.BlockList': [{ contentKey: ONE, settingsKey: SET, key: ONE }, { contentKey: TWO }],
  },
  contentData: [
    {
      contentTypeKey: card,
      key: ONE,
      values: [
        { alias: 'heading', culture: EN, segment: null, value: 'Hello' },
        { alias: 'heading', culture: FR, segment: null, value: 'Bonjour' },
        { alias: 'colour', culture: null, segment: null, value: 'red' },
      ],
    },
    {
      contentTypeKey: card,
      key: TWO,
      values: [{ alias: 'heading', culture: EN, segment: null, value: 'Only English' }],
    },
  ],
  settingsData: [
    {
      contentTypeKey: card,
      key: SET,
      values: [{ alias: 'heading', culture: FR, segment: null, value: 'Réglage' }],
    },
  ],
  ...(expose ? { expose } : {}),
})
const shown = (contentKey: string, culture: string | null, segment: string | null = null) => ({
  contentKey,
  culture,
  segment,
})

/** A list's blocks as they matter: their text by language and segment, and where each shows. */
const blocksOf = (values: readonly DocumentValue[]) => {
  const value = values.find((v) => v.alias === 'cards')?.value as Required<BlockValue>
  const data = (each: BlockData) => [
    each.key,
    (each.values ?? [])
      .map((v) => `${v.alias}|${v.culture ?? ''}|${v.segment ?? ''}=${v.value}`)
      .sort((a, b) => a.localeCompare(b)),
  ]
  return {
    content: value.contentData.map(data),
    settings: value.settingsData.map(data),
    shown: (value.expose ?? [])
      .map((e) => `${e.contentKey}|${e.culture ?? ''}|${e.segment ?? ''}`)
      .sort(),
  }
}

describe(`content files hold all of what they are made from (story 983, ${dialectUnderTest})`, () => {
  test('a block’s text in each language, and where it shows', async () => {
    const s = await site()
    const expose = [shown(ONE, EN), shown(TWO, EN), shown(ONE, FR)]
    const value = cards(await s.typeKey('card'), expose)
    const key = await s.page([{ alias: 'cards', value }])
    await s.writeOut()
    const file = s.read('pages/page-en-us.ts')
    expect(file).toContain(
      "languages: { 'en-US': { heading: 'Hello' }, 'fr-FR': { heading: 'Bonjour' } }",
    )
    expect(file).toContain("showIn: ['en-US']")
    await comesBack(s, async (at) => blocksOf(await at.values(key)))
  })

  test('a block that shows nowhere, and a list that says nothing of where', async () => {
    const s = await site()
    const type = await s.typeKey('card')
    const hidden = await s.page([{ alias: 'cards', value: cards(type, [shown(ONE, EN)]) }])
    const unsaid = await s.page([{ alias: 'cards', value: cards(type) }])
    await comesBack(s, async (at) => [
      blocksOf(await at.values(hidden)),
      blocksOf(await at.values(unsaid)),
    ])
  })

  test('a value for a segment, of a page and of a block', async () => {
    const s = await site()
    const value = cards(await s.typeKey('card'), [shown(ONE, EN, 'vip'), shown(TWO, null)])
    value.contentData[0]?.values.push({
      alias: 'heading',
      culture: EN,
      segment: 'vip',
      value: 'Hello again',
    } as never)
    const key = await s.page([
      { alias: 'title', culture: EN, value: 'Title' },
      { alias: 'title', culture: EN, segment: 'vip', value: 'For some' },
      { alias: 'cards', value },
    ])
    await comesBack(s, async (at) => {
      const values = await at.values(key)
      return [
        blocksOf(values),
        values
          .filter((v) => v.alias === 'title')
          .map((v) => [v.culture, v.segment, v.value])
          .sort(),
      ]
    })
  })

  test('a media folder’s own key and name', async () => {
    const s = await site()
    const top = await s.mediaFolder('Press: 2026')
    await s.mediaFolder('Logos', top)
    await comesBack(s, (at) => at.listed(ObjectTypes.Media))
  })

  test('the order of folders, in the Library and in media', async () => {
    const s = await site()
    for (const [at, name] of ['Zebra', 'Apple', 'Mango'].entries()) {
      await s.folder(name, null, at)
      await s.mediaFolder(name)
    }
    await comesBack(s, async (at) => [
      await at.listed(ObjectTypes.ElementContainer),
      await at.listed(ObjectTypes.Media),
    ])
  })

  test('folders in the order of their names say nothing', async () => {
    const s = await site()
    await s.folder('Apple', null, 0)
    const { written } = await s.writeOut()
    expect(written.filter((path) => path.endsWith('/.folder.ts'))).toHaveLength(1)
    expect(s.read('library/apple/.folder.ts')).not.toContain('order')
  })

  test('what a file can’t say is named', async () => {
    const s = await site()
    const key = await s.page([{ alias: 'title', culture: EN, value: 'Title' }])
    const repo = new DocumentRepository(s.db, { nodeState: s.h.server.schema.nodeState })
    await repo.setSchedule(key, [
      { culture: EN as string, publishTime: null, unpublishTime: new Date('2099-01-01') },
    ])
    const { unsaid } = (await s.writeOut()) as { unsaid?: unknown }
    expect(unsaid).toEqual([
      { file: 'content/pages/page-en-us.ts', what: ['when it goes live or comes down'] },
    ])
  })
})
