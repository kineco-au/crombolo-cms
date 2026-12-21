/**
 * The sections a bundle carries beyond its content — schema, components,
 * styles, scripts and the dictionary — gathered from a site. One place, so the
 * backoffice's Packages builder (picked items) and `crombolo site export`
 * (everything) compose a bundle the same way. `docs/bundles.md`.
 */
import { existsSync, readFileSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import type { FileSystemPort } from '@crombolo/api-management/domain'
import { typeTemplateKey } from '@crombolo/core'
import {
  type ComponentFileStore,
  ContentTypeRepository,
  currentSchemaState,
  type Db,
  DictionaryRepository,
} from '@crombolo/data'
import { templatesIn } from '@crombolo/render'
import {
  DATA_TYPES_DIR,
  DEFINITION_EXTENSION,
  exportSchemaSet,
  loadSchemaDirectory,
  MEDIA_TYPES_DIR,
  type SchemaSet,
  type SetupValue,
  setupText,
  siteFiles,
} from '@crombolo/schema'
import { BUNDLE_SECTIONS, type BundleFile, type BundleSection } from '@crombolo/transfer'
import { dictionaryToUdt, writeDictionaryUdt } from './dictionary-transfer.ts'

export interface SiteSectionSources {
  db: Db
  /** Reads a template's view, which lives on disk rather than in the row. */
  componentFiles: ComponentFileStore
  /** Where the components are, to find a page type's template in its folder (story 498). */
  componentsDir?: string
  components?: FileSystemPort
  stylesheets?: FileSystemPort
  scripts?: FileSystemPort
  /** The schema directory: read whole for `'all'`, and a picked definition's own file from it. */
  schemaDir?: string
}

/** What a Packages definition picks, by key or alias as the backoffice sends them. */
export interface SectionPicks {
  contentTypes: readonly string[]
  mediaTypes: readonly string[]
  dataTypes: readonly string[]
  languages: readonly string[]
  /** Template aliases and paths in the components tree, in one list. */
  components: readonly string[]
  stylesheets: readonly string[]
  scripts: readonly string[]
  dictionaryItems: readonly string[]
}

/** Matches a selection against a type's key or its alias, since the UI sends either. */
const picks = (selected: readonly string[]) => {
  const wanted = new Set(selected.map((value) => value.trim().toLowerCase()))
  return (type: { key?: string; alias: string }): boolean =>
    wanted.has(type.alias.toLowerCase()) ||
    (type.key !== undefined && wanted.has(type.key.toLowerCase()))
}

/** The selected slice of the site's definitions, as the files `schema/` and `components/` would hold. */
function schemaEntries(
  set: SchemaSet,
  from: SectionPicks,
  own: (key: string) => BundleFile | undefined = () => undefined,
): BundleFile[] {
  const entries: BundleFile[] = []

  const contentTypes = set.contentTypes.filter(picks(from.contentTypes))
  const mediaTypes = (set.mediaTypes ?? []).filter(picks(from.mediaTypes))
  // Member types have no picker in the builder, and the contract's definition
  // has no field for them, so a picked bundle never carries one.
  const dataTypes = set.dataTypes.filter(picks(from.dataTypes))
  const languages = set.languages.filter((language) =>
    from.languages.some((pick) => pick.toLowerCase() === language.iso.toLowerCase()),
  )

  if (
    contentTypes.length === 0 &&
    mediaTypes.length === 0 &&
    dataTypes.length === 0 &&
    languages.length === 0
  )
    return entries

  // A definition travels as its own file (story 507), imports and all; one the site has
  // no file for, as the whole set would write it.
  let written: Map<string, string> | undefined
  const writtenAt = (path: string) => {
    written ??= new Map(
      siteFiles(set, { scaffold: false, check: false }).map((f) => [f.path, f.text]),
    )
    return written.get(path)
  }
  const ownOr = (key: string, path: () => string | undefined, text?: () => string) => {
    const file = own(key)
    if (file) return entries.push(file)
    const at = path()
    const said = text ? text() : at && writtenAt(at)
    if (at && said !== undefined) entries.push({ path: at, text: said })
  }
  const SITE = '/site/schema'
  const setup = (name: string, value: SetupValue) => () =>
    setupText(`${SITE}/${name}`, undefined, value, { schemaDir: SITE })
  ownOr(
    'site:settings',
    () => `${BUNDLE_SECTIONS.schema}/schema.ts`,
    setup('schema.ts', {
      kind: 'site',
      settings: {
        version: set.version,
        ...(set.environments ? { environments: set.environments } : {}),
        ...(set.upgradedFrom ? { upgradedFrom: set.upgradedFrom } : {}),
      },
    }),
  )
  const generatedPath = (suffix: string) => () => {
    writtenAt('')
    return [...(written as Map<string, string>).keys()].find((p) => p.endsWith(suffix))
  }
  /** A type's written path in its kind's folder of `components/`, at whatever depth (story 527). */
  const generatedIn = (dir: string, alias: string) => () => {
    writtenAt('')
    return [...(written as Map<string, string>).keys()].find(
      (p) =>
        p.startsWith(`${BUNDLE_SECTIONS.components}/${dir}/`) &&
        p.endsWith(`/${alias}${DEFINITION_EXTENSION}`),
    )
  }
  for (const type of contentTypes)
    ownOr(type.alias, generatedPath(`/${type.alias}${DEFINITION_EXTENSION}`))
  for (const type of mediaTypes)
    ownOr(`media-type:${type.alias}`, generatedIn(MEDIA_TYPES_DIR, type.alias))
  for (const type of dataTypes)
    ownOr(`data-type:${type.alias}`, generatedIn(DATA_TYPES_DIR, type.alias))
  if (languages.length > 0)
    ownOr(
      'site:languages',
      () => `${BUNDLE_SECTIONS.schema}/languages.ts`,
      setup('languages.ts', { kind: 'languages', languages }),
    )
  return entries
}

/** A file of the schema directory's own: a definition or set-up file, not generated types. */
const isSchemaFile = (name: string): boolean => {
  const lower = name.toLowerCase()
  return lower.endsWith('.ts') && !lower.endsWith('.d.ts')
}

/**
 * The site's own file for a definition, by its loader key, at its path in the bundle;
 * settings and languages as `site:settings` and `site:languages`.
 */
function ownFiles(sources: SiteSectionSources): (key: string) => BundleFile | undefined {
  const { schemaDir, componentsDir } = sources
  if (!schemaDir) return () => undefined
  const files = new Map(loadSchemaDirectory(schemaDir, { componentsDir }).files)
  for (const [key, name] of [
    ['site:settings', 'schema.ts'],
    ['site:languages', 'languages.ts'],
  ] as const)
    if (existsSync(join(schemaDir, name))) files.set(key, join(schemaDir, name))
  return (key) => {
    const file = files.get(key)
    if (!file?.endsWith('.ts')) return undefined
    const at = file.startsWith(schemaDir)
      ? `${BUNDLE_SECTIONS.schema}/${relative(schemaDir, file)}`
      : componentsDir && file.startsWith(componentsDir)
        ? `${BUNDLE_SECTIONS.components}/${relative(componentsDir, file)}`
        : undefined
    return at ? { path: at.split(sep).join('/'), text: readFileSync(file, 'utf8') } : undefined
  }
}

/** Every file under the schema directory, as it stands: the whole site's schema. */
async function wholeSchema(dir: string | undefined): Promise<BundleFile[]> {
  if (!dir) return []
  const files: BundleFile[] = []
  const walk = async (at: string): Promise<void> => {
    let entries: import('node:fs').Dirent[]
    try {
      entries = await readdir(at, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const path = join(at, entry.name)
      // Story 708: a webhook is the environment's own, carried by nothing.
      if (entry.isDirectory() && at === dir && entry.name === 'webhooks') continue
      if (entry.isDirectory()) await walk(path)
      else if (isSchemaFile(entry.name))
        files.push({
          path: `${BUNDLE_SECTIONS.schema}/${relative(dir, path).split(sep).join('/')}`,
          text: await readFile(path, 'utf8'),
        })
    }
  }
  await walk(dir)
  return files
}

/** Every file a file area holds, by its path within the area. */
async function everyPath(port: FileSystemPort | undefined): Promise<string[]> {
  if (!port) return []
  const paths: string[] = []
  const walk = async (parent: string | null): Promise<void> => {
    for (const entry of (await port.children(parent)) ?? []) {
      if (entry.isFolder) await walk(entry.path)
      else paths.push(entry.path)
    }
  }
  await walk(null)
  return paths
}

/**
 * The files a selection of file-system paths resolves to, under one section.
 *
 * The section is a logical name — `styles`, not `css` — because a site holds
 * these wherever it is configured to, and the importer is what maps a section
 * onto a directory.
 */
async function fileEntries(
  port: FileSystemPort | undefined,
  paths: readonly string[],
  section: BundleSection,
): Promise<BundleFile[]> {
  if (!port) return []
  const files: BundleFile[] = []
  for (const path of paths) {
    const file = await port.read(path)
    if (!file) continue
    const within = file.path.replace(/^\/+/, '')
    files.push({ path: `${BUNDLE_SECTIONS[section]}/${within}`, text: file.content })
  }
  return files
}

async function componentEntries(
  sources: SiteSectionSources,
  keys: readonly string[],
): Promise<BundleFile[]> {
  if (keys.length === 0) return []
  // Story 498: a template is its page type's, picked by the key made from the type's or by its name.
  const wanted = new Set(keys.map((key) => key.trim().toLowerCase()))
  const placed = sources.componentsDir ? templatesIn(sources.componentsDir, 'type') : undefined
  const files: BundleFile[] = []
  for (const type of await new ContentTypeRepository(sources.db).all()) {
    if (type.isElement) continue
    if (!wanted.has(typeTemplateKey(type.key)) && !wanted.has(type.alias.toLowerCase())) continue
    const alias = placed?.get(type.alias)
    if (!alias || !sources.componentsDir) continue
    const text = await readFile(join(sources.componentsDir, `${alias}.tsx`), 'utf8').catch(
      () => undefined,
    )
    if (text !== undefined) files.push({ path: `${BUNDLE_SECTIONS.components}/${alias}.tsx`, text })
  }
  return files
}

/**
 * The components a bundle carries, from one list that holds two kinds of name.
 *
 * The contract has `templates` and `partialViews`; this side has one list, so a
 * picked component arrives either as a template alias — read through the alias
 * — or as a path in the components tree. Both are tried and the results are
 * keyed by path, so a component picked both ways is carried once.
 */
async function componentSection(
  sources: SiteSectionSources,
  picked: readonly string[],
): Promise<BundleFile[]> {
  const byPath = new Map<string, BundleFile>()
  for (const file of await componentEntries(sources, picked)) byPath.set(file.path, file)
  for (const file of await fileEntries(sources.components, picked, 'components'))
    byPath.set(file.path, file)
  return [...byPath.values()]
}

/** The dictionary as one `.udt`: the picked items, or every root item when none are named. */
async function dictionaryEntries(db: Db, keys: readonly string[] | 'all'): Promise<BundleFile[]> {
  const repo = new DictionaryRepository(db)
  const items =
    keys === 'all'
      ? await dictionaryToUdt(repo)
      : (await Promise.all(keys.map((key) => dictionaryToUdt(repo, key)))).flat()
  if (items.length === 0) return []
  return [{ path: `${BUNDLE_SECTIONS.dictionary}.udt`, text: writeDictionaryUdt(items) }]
}

/** The picked sections, or with `'all'` every one of them in full. */
export async function siteSections(
  sources: SiteSectionSources,
  selection: SectionPicks | 'all',
): Promise<BundleFile[]> {
  if (selection === 'all') {
    return [
      ...(await wholeSchema(sources.schemaDir)),
      ...(await fileEntries(sources.components, await everyPath(sources.components), 'components')),
      ...(await fileEntries(sources.stylesheets, await everyPath(sources.stylesheets), 'styles')),
      ...(await fileEntries(sources.scripts, await everyPath(sources.scripts), 'scripts')),
      ...(await dictionaryEntries(sources.db, 'all')),
    ]
  }
  // The schema version the site is actually at, so the files a package carries
  // say where they came from rather than claiming version 0.
  const state = await currentSchemaState(sources.db).catch(() => undefined)
  const schema = await exportSchemaSet(sources.db, state?.version ?? '0')
  return [
    ...schemaEntries(schema, selection, ownFiles(sources)),
    ...(await componentSection(sources, selection.components)),
    ...(await fileEntries(sources.stylesheets, selection.stylesheets, 'styles')),
    ...(await fileEntries(sources.scripts, selection.scripts, 'scripts')),
    ...(selection.dictionaryItems.length > 0
      ? await dictionaryEntries(sources.db, selection.dictionaryItems)
      : []),
  ]
}
