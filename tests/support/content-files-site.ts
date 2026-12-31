/** A site whose content is written out as content files and applied back (stories 983, 1038). */
import { expect } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { importStager } from '@crombolo/cli'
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
  type ContentImportInput,
  type CromboloConfig,
  compileSeed,
  exportSeed,
  installBundleContent,
  MediaFileStore,
  mediaStoreFor,
} from '@crombolo/server'
import { writeSeedPackage } from '../../packages/cli/src/support/seed.ts'
import { beside } from './beside.ts'
import { type Harness, signedInServer } from './harness.ts'
import { SCHEMA_TS, writeFiles } from './schema-files.ts'

export const [EN, FR] = ['en-US', 'fr-FR'] as const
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
    address: { type: textstring, name: 'Address', variesByEnvironment: true },
  },
})
`,
  'components/content-types/plain.tsx': 'export default () => <main />\n',
}

const open: Harness[] = []
const dirs: string[] = []

/** Closes the sites and takes away their folders. */
export async function closeSites() {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
}

/** A site on content files; `workspaceOnly`, one whose Main is changed by workspaces alone. */
export const contentFilesSite = (options: { workspaceOnly?: boolean } = {}) =>
  beside(() => started(options), open.length)
async function started({ workspaceOnly = false }: { workspaceOnly?: boolean }) {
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
    eachPublished: true,
    ...(workspaceOnly ? { server: { asBefore669: true } } : {}),
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
      sqliteFile: join(root, 'site.sqlite'),
      ...(workspaceOnly ? { workspaces: true, mainWorkspaceOnly: true } : {}),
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
      files: new MediaFileStore(await mediaStoreFor(h.server.config)),
      typescript: definitionPlaces(
        loadSchemaDirectory(at.schemaDir, { componentsDir: at.componentsDir }),
        at,
      ),
    })
  }
  /** Applies the content files as `site apply` does, staged and published where Main takes no other. */
  const applying = async (options: Partial<ContentImportInput> = {}) => {
    const build = await compileSeed(db, h.server.config)
    expect(build.findings).toEqual([])
    const bundle = temp()
    writeSeedPackage(build, bundle)
    const stager = importStager(h.server.config, { server: h.server, publishes: true })
    try {
      return await installBundleContent(db, h.server.config, {
        bundle,
        withoutSchema: true,
        withoutFiles: true,
        backupTaken: true,
        publish: true,
        ...(workspaceOnly ? { stage: stager.stage } : {}),
        ...options,
      })
    } finally {
      await stager.close()
    }
  }
  const apply = async () => {
    const result = await applying()
    expect([result.problems, result.check.outstanding.map((f) => f.message)]).toEqual([[], []])
    return result
  }
  return {
    h,
    db,
    root,
    writeOut,
    apply,
    applying,
    write: (path: string, text: string) => writeFileSync(join(root, 'content', path), text),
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
    /** Saves these values as all a page has. */
    save: (key: string, values: DocumentValue[]) =>
      writing(async () => {
        const now = await repo('document').byKey(key)
        if (!now) throw new Error(`Nothing has the key ${key}`)
        const { contentTypeKey, parentKey, variants } = now
        await repo('document').update({ key, contentTypeKey, parentKey, values, variants })
      }),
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
export type ContentFilesSite = Awaited<ReturnType<typeof contentFilesSite>>

export const [ONE, TWO, SET] = [
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333',
] as const
/** A shared list of two cards, with text in each language. */
export const cards = (card: string, expose?: unknown[]) => ({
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
export const shown = (
  contentKey: string,
  culture: string | null,
  segment: string | null = null,
) => ({
  contentKey,
  culture,
  segment,
})

/** A list's blocks as they matter: their text by language and segment, and where each shows. */
export const blocksOf = (values: readonly DocumentValue[]) => {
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
