/**
 * A site whose own earlier file is given back to it, written straight to Main, as a new site's first
 * content is, or staged and published at once, so that the two can be held to one answer (stories 978, 981).
 */
import { expect } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { contentImport, importStager, siteReplaceCheck } from '@crombolo/cli'
import { ObjectTypes, typeTemplateKey } from '@crombolo/core'
import {
  asMainWriter,
  type ContentKind,
  ContentTypeRepository,
  DocumentRepository,
  FolderRepository,
  MediaAccessRepository,
  NodeRepository,
  type NodeRow,
  PublicAccessRepository,
} from '@crombolo/data'
import { type CromboloConfig, exportSite, VERSION } from '@crombolo/server'
import { type BundleNode, exportBundle, writeBundle, writeBundlePackage } from '@crombolo/transfer'
import { type Harness, signedInServer } from './harness.ts'
import { SCHEMA_TS, writeFiles } from './schema-files.ts'

export const WAYS = ['straight to Main', 'staged and published'] as const
export type Way = (typeof WAYS)[number]

export const EN = 'en-US'
export const FR = 'fr-FR'

const from = "from '@crombolo/crombolo/schema'"
const fields = (varies: boolean) =>
  `{
    title: { type: textstring, name: 'Title'${varies ? ', variesByCulture: true' : ''} },
    intro: { type: textstring, name: 'Intro'${varies ? ', variesByCulture: true' : ''} },
    address: { type: textstring, name: 'Address', variesByEnvironment: true${varies ? ', variesByCulture: true' : ''} },
  }`
const FILES = {
  'schema/schema.ts': SCHEMA_TS,
  'schema/languages.ts': `import { language } ${from}

export const enUS = language({ iso: 'en-US', name: 'English', default: true })

export const frFR = language({ iso: 'fr-FR', name: 'French' })
`,
  'components/content-types/plain.type.ts': `import { pageType, textstring } ${from}

export const plain = pageType({
  name: 'Plain',
  allowAtRoot: true,
  get allowChildren() {
    return [plain]
  },
  properties: ${fields(false)},
})
`,
  'components/content-types/plain.tsx': 'export default () => <main />\n',
  'components/content-types/localised.type.ts': `import { pageType, textstring } ${from}

export const localised = pageType({
  name: 'Localised',
  allowAtRoot: true,
  variesByCulture: true,
  properties: ${fields(true)},
})
`,
  'components/content-types/localised.tsx': 'export default () => <main />\n',
  'components/content-types/quote.type.ts': `import { blockType, textstring } ${from}

export const quote = blockType({
  name: 'Quote',
  allowInLibrary: true,
  properties: ${fields(false)},
})
`,
  'components/content-types/banner.type.ts': `import { blockType, textstring } ${from}

export const banner = blockType({
  name: 'Banner',
  allowInLibrary: true,
  variesByCulture: true,
  properties: ${fields(true)},
})
`,
  'components/media-types/photo.type.ts': `import { mediaType, textstring } ${from}

export const photo = mediaType({
  name: 'Photo',
  allowAtRoot: true,
  properties: ${fields(false)},
})
`,
  'components/media-types/album.type.ts': `import { mediaType, textstring } ${from}

export const album = mediaType({
  name: 'Album',
  allowAtRoot: true,
  get allowChildren() {
    return [album]
  },
  properties: ${fields(false)},
})
`,
  'components/media-types/poster.type.ts': `import { mediaType, textstring } ${from}

export const poster = mediaType({
  name: 'Poster',
  allowAtRoot: true,
  variesByCulture: true,
  properties: ${fields(true)},
})
`,
}

const KIND_OF = {
  plain: 'document',
  localised: 'document',
  quote: 'element',
  banner: 'element',
  photo: 'media',
  album: 'media',
  poster: 'media',
} as const satisfies Record<string, ContentKind>
export type TypeAlias = keyof typeof KIND_OF
const varies = (type: TypeAlias) => ['localised', 'banner', 'poster'].includes(type)

type Fields = Partial<Record<'name' | 'title' | 'intro' | 'address', string>>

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

export async function importingSite(way: Way) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const temp = (name: string) => {
    const dir = mkdtempSync(join(process.cwd(), 'output', `${name}-`))
    dirs.push(dir)
    return dir
  }
  const root = temp('import-ways')
  for (const dir of ['css', 'scripts', 'media']) mkdirSync(join(root, dir), { recursive: true })
  writeFiles(root, FILES)
  const staged = way === 'staged and published'
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
      sqliteFile: join(root, 'site.sqlite'),
      ...(staged ? { workspaces: true } : {}),
    } as Partial<CromboloConfig>,
  })
  open.push(h)
  const db = h.server.db
  const repo = (kind: ContentKind) =>
    new DocumentRepository(db, { kind, nodeState: h.server.schema.nodeState })
  const writing = <T>(work: () => Promise<T>) =>
    asMainWriter({ goesAhead: true, silent: true, since: new Date() }, work)
  const made = new Map<string, TypeAlias>()
  const of = (key: string) => repo(KIND_OF[made.get(key) as TypeAlias])

  /** What an item holds: its fields, those in a language as `title@fr-FR`. */
  const read = (
    page: { variants: Array<{ culture: string | null; name: string }>; values: unknown[] } | null,
  ): Record<string, unknown> | null =>
    page && {
      ...Object.fromEntries(
        page.variants.map((v) => [`name${v.culture ? `@${v.culture}` : ''}`, v.name]),
      ),
      ...Object.fromEntries(
        (
          page.values as Array<{
            alias: string
            culture: string | null
            environment?: string | null
            value: unknown
          }>
        )
          .filter((v) => (v.value ?? '') !== '')
          .map((v) => [
            `${v.alias}${v.environment ? `@${v.environment}` : ''}${v.culture ? `@${v.culture}` : ''}`,
            v.value,
          ]),
      ),
    }

  /** Saves fields over what is there, in a language where the item is in any. */
  const save = (
    key: string,
    given: Fields,
    culture: string | null = null,
    /** Whose own values they are; the shared ones without. */
    environment: string | null = null,
    workspace?: number,
  ) =>
    writing(async () => {
      const items = of(key).inWorkspace(workspace)
      const now = await items.byKey(key)
      if (!now) throw new Error(`Nothing has the key ${key}`)
      const { name, ...values } = given
      const at = now.variants.find((v) => v.culture === culture)
      await items.update({
        key,
        contentTypeKey: now.contentTypeKey,
        parentKey: now.parentKey,
        values: [
          ...now.values.filter(
            (v) =>
              v.culture !== culture ||
              (v.environment ?? null) !== environment ||
              !(v.alias in values),
          ),
          ...Object.entries(values).map(([alias, value]) => ({
            alias,
            culture,
            segment: null,
            ...(environment ? { environment } : {}),
            value,
          })),
        ],
        variants: [
          ...now.variants
            .filter((v) => v !== at)
            .map((v) => ({ culture: v.culture, segment: v.segment, name: v.name })),
          { culture, segment: null, name: name ?? at?.name ?? 'Unnamed' },
        ],
      })
    })
  const publish = (key: string, cultures: string[] | null = null) =>
    writing(() => of(key).publish(key, cultures))

  /** Makes an item, in English where its type is in languages, and publishes it unless told not to. */
  const make = async (
    type: TypeAlias,
    { name, ...values }: Fields & { name: string },
    options: { draft?: boolean; parent?: string } = {},
  ) => {
    const kind = KIND_OF[type]
    const types = new ContentTypeRepository(db, kind === 'media' ? { kind: 'media' } : {})
    const typeKey = (await types.byAlias(type))?.key as string
    const culture = varies(type) ? EN : null
    const { key } = await writing(() =>
      repo(kind).create({
        key: crypto.randomUUID(),
        contentTypeKey: typeKey,
        componentKey: kind === 'document' ? typeTemplateKey(typeKey) : null,
        parentKey: options.parent ?? null,
        values: Object.entries(values).map(([alias, value]) => ({
          alias,
          culture,
          segment: null,
          value,
        })),
        variants: [{ culture, segment: null, name }],
      }),
    )
    made.set(key, type)
    if (kind !== 'media' && !options.draft) await publish(key)
    return key
  }

  /** A blueprint of a page, for those who may see the page. */
  const blueprintOf = async (page: string) => {
    const from = await of(page).byKey(page)
    if (!from) throw new Error(`Nothing has the key ${page}`)
    const { key } = await writing(() =>
      repo('blueprint').create({
        key: crypto.randomUUID(),
        contentTypeKey: from.contentTypeKey,
        parentKey: null,
        values: from.values,
        variants: [{ culture: null, segment: null, name: 'Blueprint' }],
        copyOf: page,
      }),
    )
    return key
  }

  const file = async (options: { drafts?: boolean } = {}) => {
    const out = join(temp('import-file'), 'site.tgz')
    await exportSite(db, h.server.config, { out, ...options })
    return out
  }

  /** Imports the file the way this site takes one, publishing what it has live. */
  const take = async (
    bundle: string,
    options: Partial<Parameters<typeof contentImport>[1]> = {},
    /** Whether staging it is to find nothing to change. */
    nothing = false,
    /** What keeps it waiting instead of being published. */
    held?: string,
  ) => {
    const stager = importStager(h.server.config, { server: h.server, publishes: true })
    try {
      const result = await contentImport(h.server.config, {
        bundle,
        publish: true,
        ...(options.replace ? {} : { resolveAll: 'take-bundle' as const }),
        backupTaken: true,
        ...(staged ? { stage: stager.stage } : { firstContent: true }),
        server: h.server,
        ...options,
      })
      expect(result.problems).toEqual([])
      if (staged && nothing) expect(result.staged).toBeNull()
      else if (staged && held) {
        expect(result.staged?.notSent?.items.join(' ')).toContain(held)
        expect(result.staged?.publishedToMain).toBeFalsy()
      } else if (staged) {
        expect(result.staged?.notSent).toBeUndefined()
        expect(result.staged?.publishedToMain?.changeId).toBeTruthy()
      } else {
        expect(result.check.outstanding).toEqual([])
        expect(result.runId).toBeTruthy()
      }
      return result
    } finally {
      await stager.close()
      await h.server.poll()
    }
  }

  /** What an import of the file straight to Main asks, writing nothing. */
  const asks = async (bundle: string) => {
    const { runId, check } = await contentImport(h.server.config, {
      bundle,
      publish: true,
      backupTaken: true,
      firstContent: true,
      server: h.server,
    })
    expect(runId).toBeUndefined()
    return check.outstanding
  }

  /** A package of some items by key, without what is above or below them unless it is named too. */
  const packageOf = async (keys: string[], left: (node: BundleNode) => BundleNode = (n) => n) => {
    const nodes = await new NodeRepository(db).byKeys(keys)
    const { set } = await exportBundle(db, {
      roots: keys.map((key) => nodes.find((node) => node.key === key) as NodeRow),
      asGiven: keys,
      descendants: false,
      snapshot: 'published',
      blueprints: false,
      withBlobs: false,
      siteName: 'source',
      nodeId: 'source',
    })
    const dir = temp('import-package')
    const packed = writeBundle({ ...set, nodes: set.nodes.map(left) }, undefined, [])
    for (const file of writeBundlePackage(packed, {
      name: '@acme/part',
      version: '1.0.0',
      id: 'acme-part',
      label: 'Part',
      peerRange: `^${VERSION}`,
      bundleType: 'site',
      private: true,
    })) {
      const path = join(dir, file.path)
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, file.bytes ?? (file.text as string))
    }
    return dir
  }

  return {
    h,
    db,
    make,
    blueprintOf,
    removeBlueprint: (key: string) => writing(() => repo('blueprint').delete(key)),
    packageOf,
    /** Moves an item with nothing kept of it, as an import before 0.117.0 misplaced one. */
    misplace: (key: string, parent: string | null) =>
      writing(async () => expect(await of(key).move(key, parent)).toBe('moved')),
    /** Moves an item as an editor does. One in the recycle bin comes out of it. */
    move: async (key: string, parent: string | null) => {
      const done = await h.call(
        `/umbraco/management/api/v1/${KIND_OF[made.get(key) as TypeAlias]}/${key}/move`,
        {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ target: parent ? { id: parent } : null }),
        },
      )
      expect(done.status).toBe(200)
      await h.server.poll()
    },
    /** What an item of a type can be put in: a page, a media item or a Library folder. */
    place: async (type: TypeAlias, name: string) => {
      const kind = KIND_OF[type]
      if (kind === 'document') return make('plain', { name })
      if (kind === 'element')
        return writing(
          async () =>
            (
              await new FolderRepository(
                db,
                ObjectTypes.ElementContainer,
                ObjectTypes.Element,
              ).create({ name, parentKey: null })
            ).key,
        )
      return make('album', { name })
    },
    bin: (key: string) =>
      writing(async () => expect(await of(key).moveToRecycleBin(key)).toBe(true)),
    sort: (type: TypeAlias, parent: string | null, keys: string[], workspace?: number) =>
      writing(async () =>
        expect(
          await repo(KIND_OF[type])
            .inWorkspace(workspace)
            .sort(
              parent,
              keys.map((key, sortOrder) => ({ key, sortOrder })),
            ),
        ).toBe('sorted'),
      ),
    /** The names below a parent, in the order they are shown. */
    names: async (type: TypeAlias, parent: string | null) =>
      (await repo(KIND_OF[type]).children(parent, 0, 100)).items.map((item) => item.text),
    save,
    publish,
    file,
    take,
    asks,
    remove: (key: string) => writing(() => of(key).delete(key)),
    unpublish: (key: string, cultures: string[] | null = null) =>
      writing(() => of(key).unpublish(key, cultures)),
    draft: async (key: string) => read((await of(key).byKey(key)) ?? null),
    /** What visitors are given of it, or null. */
    served: async (key: string) => {
      const [page, named] = [await of(key).byKeyPublished(key), await of(key).byKeyLive(key)]
      return read(page && named ? { ...page, variants: named.variants } : null)
    },
    live: async (key: string) =>
      ((await of(key).eventMarkers(key))?.served ?? []).flatMap((s) =>
        s.eventId === null ? [] : [s.culture ?? 'whole'],
      ),
    access: new PublicAccessRepository(db),
    mediaAccess: new MediaAccessRepository(db),
    replaceCheck: async (bundle: string) =>
      (await siteReplaceCheck(h.server.config, { bundle, replace: 'replace' })).summary,
  }
}
