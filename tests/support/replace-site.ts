/** A site replaced with a file of its own (stories 836 and 985). */
import { expect } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { contentImport, siteReplaceCheck } from '@crombolo/cli'
import { SYSTEM_MEDIA_TYPE_KEYS, typeTemplateKey } from '@crombolo/core'
import {
  asMainWriter,
  type ContentKind,
  ContentTypeRepository,
  DocumentRepository,
  FolderRepository,
  NodeRepository,
  ObjectTypes,
} from '@crombolo/data'
import { type CromboloConfig, exportSite } from '@crombolo/server'
import { revertRun } from '@crombolo/transfer'
import { type Harness, ORIGIN, signedInServer } from './harness.ts'
import { SCHEMA_TS, writeFiles } from './schema-files.ts'

const open: Harness[] = []
const dirs: string[] = []

/** Closes and deletes the sites a test opened. */
export async function closeReplaceSites() {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
}

export const temp = (name: string) => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const dir = mkdtempSync(join(process.cwd(), 'output', `${name}-`))
  dirs.push(dir)
  return dir
}

const FILES = {
  'schema/schema.ts': SCHEMA_TS,
  'schema/languages.ts': `import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English', default: true })

export const frFR = language({ iso: 'fr-FR', name: 'French' })
`,
  'components/data-types/quotes.type.ts': `import { dataType } from '@crombolo/crombolo/schema'
import { quote } from '../content-types/quote.type.ts'

export const quotes = dataType({
  name: 'Quotes',
  editor: 'Umbraco.BlockList',
  config: { validationLimit: { max: 1 } },
  blocks: [{ element: quote }],
})
`,
  'components/content-types/plain.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'
import { quotes } from '../data-types/quotes.type.ts'

export const plain = pageType({
  name: 'Plain',
  allowAtRoot: true,
  get allowChildren() {
    return [plain]
  },
  properties: {
    title: { type: textstring, name: 'Title' },
    quotes: { type: quotes, name: 'Quotes' },
  },
})
`,
  'components/content-types/plain.tsx': 'export default () => <main>A plain page</main>\n',
  'components/content-types/localised.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const localised = pageType({
  name: 'Localised',
  allowAtRoot: true,
  variesByCulture: true,
  properties: { title: { type: textstring, name: 'Title', variesByCulture: true } },
})
`,
  'components/content-types/localised.tsx': 'export default () => <main />\n',
  'components/content-types/quote.type.ts': `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const quote = blockType({
  name: 'Quote',
  allowInLibrary: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`,
  'components/content-types/banner.type.ts': `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const banner = blockType({
  name: 'Banner',
  allowInLibrary: true,
  variesByCulture: true,
  properties: { title: { type: textstring, name: 'Title', variesByCulture: true } },
})
`,
}

/** One site, whose own earlier file it is replaced with: what crosses between two is the file alone. */
export async function replaceSite(config: Partial<CromboloConfig> = {}) {
  const root = temp('replaced')
  for (const dir of ['css', 'scripts', 'media']) mkdirSync(join(root, dir), { recursive: true })
  writeFiles(root, FILES)
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
      sqliteFile: join(root, 'site.sqlite'),
      deliveryApi: { enabled: true },
      ...config,
    } as Partial<CromboloConfig>,
  })
  open.push(h)
  const db = h.server.db
  const types = new ContentTypeRepository(db)
  const nodes = new NodeRepository(db)
  const repo = (kind: ContentKind) =>
    new DocumentRepository(db, { kind, nodeState: h.server.schema.nodeState })
  const writing = <T>(work: () => Promise<T>) =>
    asMainWriter({ goesAhead: true, silent: true, since: new Date() }, work)
  const kindOf = (type: string): ContentKind =>
    type === 'quote' || type === 'banner' ? 'element' : 'document'
  const made = new Map<string, ContentKind>()
  const of = (key: string) => repo(made.get(key) as ContentKind)

  const make = (
    type: string,
    name: string,
    parentKey: string | null = null,
    languages: string[] = ['en-US', 'fr-FR'],
  ) =>
    writing(async () => {
      const cultures = type === 'localised' || type === 'banner' ? languages : [null]
      const kind = kindOf(type)
      const typeKey = (await types.byAlias(type))?.key as string
      const { key } = await repo(kind).create({
        key: crypto.randomUUID(),
        contentTypeKey: typeKey,
        componentKey: kind === 'document' ? typeTemplateKey(typeKey) : null,
        parentKey,
        values: cultures.map((culture) => ({
          alias: 'title',
          culture,
          segment: null,
          value: `${name} ${culture ?? ''}`.trim(),
        })),
        variants: cultures.map((culture) => ({
          culture,
          segment: null,
          name: culture ? `${name} ${culture}` : name,
        })),
      })
      made.set(key, kind)
      await repo(kind).publish(key, null)
      return key
    })
  const live = async (key: string) =>
    ((await of(key).eventMarkers(key))?.served ?? []).flatMap((s) =>
      s.eventId === null ? [] : [s.culture ?? 'whole'],
    )
  const down = (key: string, cultures: string[] | null = null) =>
    writing(() => of(key).unpublish(key, cultures))
  const up = (key: string, cultures: string[] | null = null) =>
    writing(() => of(key).publish(key, cultures, { beneathUnpublished: true }))
  const at = (key: string, publish: Date | null, unpublish: Date | null, culture?: string) =>
    writing(() =>
      of(key).setSchedule(key, [
        { culture: culture ?? null, publishTime: publish, unpublishTime: unpublish },
      ]),
    )
  const times = (key: string) => of(key).scheduleEntries(key)
  const file = async (options: { drafts?: boolean } = {}) => {
    const out = join(temp('file'), 'site.tgz')
    await exportSite(db, h.server.config, { out, ...options })
    return out
  }
  const check = async (bundle: string) =>
    (await siteReplaceCheck(h.server.config, { bundle, replace: 'replace' })).summary
  const replace = async (bundle: string, mode: 'replace' | 'replace-all' = 'replace') => {
    const result = await contentImport(h.server.config, {
      bundle,
      replace: mode,
      backupTaken: true,
    })
    expect(result.problems).toEqual([])
    expect(result.check.outstanding).toEqual([])
    expect(result.publishFailures).toEqual([])
    await h.server.poll()
    return result.runId as string
  }
  const revert = async (run: string) => {
    const result = await revertRun(db, run, { nodeId: 'test' })
    expect(result.runId).toBeDefined()
    await h.server.poll()
    return result.runId as string
  }
  const status = async (path: string) => (await h.server.fetch(new Request(ORIGIN + path))).status
  const text = async (path: string) => (await h.server.fetch(new Request(ORIGIN + path))).text()
  const media = (name: string, parentKey: string | null = null, type = 'Folder') =>
    writing(async () => {
      const { key } = await repo('media').create({
        key: crypto.randomUUID(),
        contentTypeKey: SYSTEM_MEDIA_TYPE_KEYS[type as keyof typeof SYSTEM_MEDIA_TYPE_KEYS],
        parentKey,
        values: [],
        variants: [{ culture: null, segment: null, name }],
      })
      made.set(key, 'media')
      return key
    })
  const foldersOf = (kind: 'element' | 'blueprint') =>
    kind === 'element'
      ? new FolderRepository(db, ObjectTypes.ElementContainer, ObjectTypes.Element)
      : new FolderRepository(
          db,
          ObjectTypes.DocumentBlueprintContainer,
          ObjectTypes.DocumentBlueprint,
        )
  const folder = async (
    name: string,
    parentKey: string | null = null,
    kind: 'element' | 'blueprint' = 'element',
  ) => (await writing(() => foldersOf(kind).create({ name, parentKey }))).key
  const move = (key: string, parentKey: string | null) =>
    writing(() => of(key).move(key, parentKey, { keepNames: true }))
  /** Saves another title, as a draft. */
  const retitle = (key: string, value: string) =>
    writing(async () => {
      const now = await of(key).byKey(key)
      if (!now) throw new Error(`Nothing has the key ${key}`)
      await of(key).update({
        key,
        contentTypeKey: now.contentTypeKey,
        parentKey: now.parentKey,
        values: now.values.map((v) => ({ ...v, value })),
        variants: now.variants.map(({ culture, segment, name }) => ({ culture, segment, name })),
      })
    })
  /** Where something is: what it is in by name, null at the top; 'bin', or undefined where it is gone. */
  const where = async (key: string): Promise<string | null | undefined> => {
    const row = await nodes.byKey(key)
    if (!row) return undefined
    if (row.trashed) return 'bin'
    return row.parentId > 0 ? ((await nodes.byId(row.parentId))?.text ?? null) : null
  }
  return {
    h,
    db,
    nodes,
    of,
    media,
    folder,
    move,
    retitle,
    where,
    make,
    live,
    down,
    up,
    at,
    times,
    file,
    check,
    replace,
    revert,
    status,
    text,
  }
}
