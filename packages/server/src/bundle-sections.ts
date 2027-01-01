/**
 * The sections a bundle carries beyond its content: schema, views, partials,
 * styles, scripts and dictionary items. `docs/bundles.md`.
 *
 * A bundle names what a file *is*, never where it goes — the destination site
 * decides that from its own configuration, so a bundle written against one
 * layout installs into another. This module owns that mapping, and the order
 * applying them has to happen in: structure before the content that needs it,
 * views before the content that names a template.
 *
 * Checking is read-only and has to answer "what would the schema do" *before*
 * anything is written, which `checkSchemaDirectory` cannot do against files that
 * are not there yet. So the check runs against a copy of the site's `schema/`
 * with the bundle's files laid over it — the site's own directory is never
 * touched until an apply.
 */
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { isMemberTypeBefore, MEMBER_TYPES_BEFORE, MEMBER_TYPES_NOW } from '@crombolo/core'
import { appendCacheInstruction, type Db, isListedSiteFile, LEFT_OUT_PREFIX } from '@crombolo/data'
import { effectiveProperties, loadSchemaDirectory, WORKFLOWS_DIR } from '@crombolo/schema'
import type { BundleSection, CheckOptions, LoadedBundle } from '@crombolo/transfer'
import { BUNDLE_SECTIONS, CODE_DIR } from '@crombolo/transfer'
import { writeFileAtomic } from './atomic-write.ts'
import { moduleFilesOf, namesModule, stylesheetModules, stylesheetsIn } from './change-code.ts'
import type { CromboloConfig } from './config.ts'
import { isDefinitionKey } from './definition-tree.ts'
import { importDictionaryUdt } from './dictionary-transfer.ts'
import { isGroupFile } from './group-files.ts'
import { logger } from './logging.ts'
import { RevertProgress } from './revert-progress.ts'
import type { FileWrite } from './scheduled-in-main.ts'
import { checkSchemaDirectory, syncSchemaDirectory } from './schema.ts'
import { publishSchema } from './schema-store.ts'
import { sinceCopied } from './since-copied.ts'
import { type LeftHere, leftHere, type NeededHere, neededHere, sitesOwnKind } from './sites-own.ts'
import {
  copyInto,
  type FileBack,
  type FileHash,
  type FilePlace,
  type FilesPart,
  type FilesTold,
  fileHash,
  filesTold,
  noteWritten,
  putFilesBack,
  takeAway,
  textHash,
  type WrittenFile,
  writtenBy,
} from './written-files.ts'

/** What applying one carried file would do to the destination. */
export type FileAction = 'create' | 'overwrite' | 'unchanged'

export interface SectionFile {
  /** The path inside the bundle, e.g. `views/homePage.tsx`. */
  path: string
  /** Where it would land on this site. */
  target: string
  action: FileAction
}

export interface SectionPlan {
  files: SectionFile[]
  /** How many dictionary items the bundle carries, when it carries any. */
  dictionaryItems: number
  /**
   * What the schema half would do, checked against an overlay rather than the
   * site: `none` when the bundle carries no schema.
   */
  schema: { classification: string; findings: string[] } | undefined
  /**
   * The value migrations the bundle carries, `schema/migrations/<name>`: code,
   * listed and never run by a check; they run only at install (story 300).
   */
  migrations: string[]
  /** Sections present in the bundle, for a caller that only wants to say so. */
  sections: BundleSection[]
}

export interface SectionOptions {
  /** Skip the schema half, leaving the site's own structure alone. */
  withoutSchema?: boolean
  /** Skip views, partials, styles and scripts. */
  withoutFiles?: boolean
  /**
   * Allow replacing files this site already has.
   *
   * Off by default, and an install is refused while any file would be
   * replaced. These files are editable in the backoffice — a stylesheet, a
   * template, a content type — so overwriting one destroys somebody's work,
   * and this site may well have no git to recover it from.
   */
  replaceFiles?: boolean
}

/**
 * Where an install keeps the files it replaced, under the site.
 *
 * A sibling of the components cache, not inside it: `.crombolo/components` is
 * rebuilt from `components/` and cleared at boot, and these have to outlive a
 * restart to be worth taking.
 */
export const RUN_BACKUP_DIR = join('.crombolo', 'transfer')

/** What one install did to the files, so a revert can undo exactly that. */
interface FileRecord {
  path: string
  action: FileAction
}

const RECORD_FILE = 'files.json'
const REPLACED_DIR = 'replaced'

/** Where each section lands, from the site's own configuration. */
function destinationOf(config: CromboloConfig, section: BundleSection): string | undefined {
  switch (section) {
    case 'schema':
      return config.schemaDir
    case 'components':
      return config.componentsDir
    case 'styles':
      return config.stylesheetsDir
    case 'scripts':
      return config.scriptsDir
    case 'public':
      return config.publicDir
    case 'dictionary':
      return undefined
  }
}

const FILE_SECTIONS: readonly BundleSection[] = ['components', 'styles', 'scripts', 'public']

/** The path inside a section, with the section's own directory stripped. */
const withinSection = (path: string, section: BundleSection): string =>
  path.slice(`${BUNDLE_SECTIONS[section]}/`.length)

/** A value migration a bundle carries: code, run when the schema syncs. */
export const isMigration = (path: string): boolean =>
  /^migrations\/[^/]+\.(ts|js)$/i.test(withinSection(path, 'schema'))

/** The value migrations a bundle would add or change here: code, as its `code/` is. */
export function migrationChanges(config: CromboloConfig, carried: CarriedSections): SectionFile[] {
  return (carried.carries.schema ?? [])
    .filter(isMigration)
    .map((path) => {
      const target = join(config.schemaDir, withinSection(path, 'schema'))
      return { path, target, action: actionFor(target, sourceOf(carried, path)) }
    })
    .filter((file) => file.action !== 'unchanged')
}

/** The user groups a bundle would add or change here: what their members may do (story 482). */
export function groupChanges(config: CromboloConfig, carried: CarriedSections): SectionFile[] {
  return (carried.carries.schema ?? [])
    .map((path) => {
      const target = join(config.schemaDir, withinSection(path, 'schema'))
      return { path, target, action: actionFor(target, sourceOf(carried, path)) }
    })
    .filter(
      (file) =>
        file.action !== 'unchanged' &&
        isGroupFile(relative(config.schemaDir, file.target).split(sep).join('/')),
    )
}

/**
 * The stylesheets and scripts a bundle would add or change here that are code (story 483):
 * a stylesheet with an `@plugin` or `@config` line, and a file such a line names in the
 * site's stylesheets or the bundle's own, as `codeFilesOf` finds them in a change.
 */
export function stylesheetCodeChanges(
  config: CromboloConfig,
  carried: CarriedSections,
): SectionFile[] {
  const placed = (['styles', 'scripts'] as const).flatMap((section) =>
    (carried.carries[section] ?? []).map((path) => {
      const target = resolve(destinationOf(config, section) as string, withinSection(path, section))
      return { path, target, section, action: actionFor(target, sourceOf(carried, path)) }
    }),
  )
  const sheets = new Map<string, string>()
  for (const path of stylesheetsIn(resolve(config.stylesheetsDir)))
    sheets.set(path, readFileSync(path, 'utf8'))
  const loading = new Set<string>()
  for (const file of placed) {
    if (file.section !== 'styles' || !file.target.toLowerCase().endsWith('.css')) continue
    const css = read(carried, file.path)
    sheets.set(file.target, css)
    if (stylesheetModules(css).length > 0) loading.add(file.path)
  }
  const modules = moduleFilesOf(sheets)
  return placed
    .filter(
      (file) =>
        file.action !== 'unchanged' &&
        (loading.has(file.path) || modules.some((module) => namesModule(module, file.target))),
    )
    .map(({ path, target, action }) => ({ path, target, action }))
}

/** The templates a bundle would add or change here: code the server runs (story 336). */
export function componentChanges(config: CromboloConfig, carried: CarriedSections): SectionFile[] {
  // A definition is read and never run, so it is not code the server would import (story 527).
  return (carried.carries.components ?? [])
    .filter((path) => !isDefinitionKey(path))
    .map((path) => {
      const target = join(config.componentsDir, withinSection(path, 'components'))
      return { path, target, action: actionFor(target, sourceOf(carried, path)) }
    })
    .filter((file) => file.action !== 'unchanged')
}

/** Compared as bytes: a public file is an image as often as it is text. */
function actionFor(target: string, source: string): FileAction {
  if (!existsSync(target)) return 'create'
  try {
    if (statSync(target).size !== statSync(source).size) return 'overwrite'
    return readFileSync(target).equals(readFileSync(source)) ? 'unchanged' : 'overwrite'
  } catch {
    return 'overwrite'
  }
}

export interface CarriedSections {
  /** Section → the bundle paths it carries. */
  carries: Partial<Record<BundleSection, string[]>>
  /** Bundle path → the file on disk holding it. */
  files: Map<string, string>
}

/**
 * What a loaded bundle carries, or nothing when it is content-only. Story 540: member types
 * one made by 0.94 to 0.95.2 carries under `components/` are read as the settings they are now.
 */
export function carriedSections(loaded: LoadedBundle): CarriedSections {
  const carries = loaded.set?.manifest.carries ?? {}
  const before = (carries.components ?? []).filter(isMemberTypeBefore)
  if (before.length === 0) return { carries, files: loaded.files }
  const now = (path: string) => `${MEMBER_TYPES_NOW}${path.slice(MEMBER_TYPES_BEFORE.length)}`
  const files = new Map(loaded.files)
  for (const path of before) {
    const file = files.get(path)
    files.delete(path)
    if (file) files.set(now(path), file)
  }
  return {
    carries: {
      ...carries,
      components: (carries.components ?? []).filter((path) => !isMemberTypeBefore(path)),
      schema: [...(carries.schema ?? []), ...before.map(now)],
    },
    files,
  }
}

/** Story 684: a carried file left as it is here, because a workflow covers its kind. */
export interface CoveredFile {
  key: string
  name: string
  workflow: string
}

const filesUnder = (dir: string, at = ''): string[] =>
  existsSync(dir)
    ? readdirSync(join(dir, at), { withFileTypes: true }).flatMap((entry) => {
        const rel = at ? `${at}/${entry.name}` : entry.name
        return entry.isDirectory() ? filesUnder(dir, rel) : entry.isFile() ? [rel] : []
      })
    : []

/**
 * Story 684: carried sections with each file a workflow covers left as it is here: carried as
 * the site's own when the site has it, not carried when it has not, and under a replace, kept
 * when the bundle leaves it out. Answers those that would have changed, each with its workflow.
 */
export function keepCoveredFiles(
  config: CromboloConfig,
  carried: CarriedSections,
  coveredBy: (key: string) => string | undefined,
  replace: boolean,
): { carried: CarriedSections; left: CoveredFile[] } {
  const files = new Map(carried.files)
  const carries = { ...carried.carries }
  const left: CoveredFile[] = []
  for (const [section, prefix] of Object.entries(LISTED_AS) as [BundleSection, string][]) {
    const destination = destinationOf(config, section)
    if (!destination) continue
    const paths = carried.carries[section] ?? []
    const kept: string[] = []
    for (const path of paths) {
      const inside = withinSection(path, section)
      const workflow = coveredBy(`${prefix}${inside}`)
      if (!workflow) {
        kept.push(path)
        continue
      }
      const here = join(destination, inside)
      const has = existsSync(here)
      if (has) {
        files.set(path, here)
        kept.push(path)
      }
      if (!has || !readFileSync(here).equals(readFileSync(sourceOf(carried, path))))
        left.push({ key: `${prefix}${inside}`, name: basename(inside), workflow })
    }
    if (replace) {
      const carriedHere = new Set(paths.map((path) => withinSection(path, section)))
      for (const inside of filesUnder(destination)) {
        if (carriedHere.has(inside)) continue
        const workflow = coveredBy(`${prefix}${inside}`)
        if (!workflow) continue
        const path = `${BUNDLE_SECTIONS[section]}/${inside}`
        files.set(path, join(destination, inside))
        kept.push(path)
        left.push({ key: `${prefix}${inside}`, name: basename(inside), workflow })
      }
    }
    if (kept.length > 0 || carries[section]) carries[section] = kept
  }
  return { carried: { carries, files }, left }
}

/**
 * Story 689: for a replace, the site's workflows its file does not carry, carried as the site's
 * own, so a replace keeps them: removing a workflow is done in Settings or by
 * `crombolo workflows remove`, never by a file that lacks it.
 */
export function keepSiteWorkflows(
  config: CromboloConfig,
  carried: CarriedSections,
): CarriedSections {
  const dir = join(config.componentsDir, WORKFLOWS_DIR)
  const paths = carried.carries.components ?? []
  const has = new Set(paths)
  const kept = filesUnder(dir)
    .map((inside) => [`${BUNDLE_SECTIONS.components}/${WORKFLOWS_DIR}/${inside}`, inside] as const)
    .filter(([path]) => !has.has(path))
  if (kept.length === 0) return carried
  const files = new Map(carried.files)
  for (const [path, inside] of kept) files.set(path, join(dir, inside))
  return {
    carries: { ...carried.carries, components: [...paths, ...kept.map(([path]) => path)].sort() },
    files,
  }
}

const carriesSchema = (paths: readonly string[] = []) => paths.length > 0

/** The files of the site's member types, user groups and workflows, by the path a bundle has. */
function sitesOwnHere(config: CromboloConfig, schema: boolean): Map<string, string> {
  const here = new Map<string, string>()
  for (const section of ['schema', 'components'] as const) {
    const dir = section === 'schema' ? config.schemaDir : config.componentsDir
    if (section === 'schema' && !schema) continue
    for (const inside of filesUnder(dir)) {
      const path = `${BUNDLE_SECTIONS[section]}/${inside}`
      if (sitesOwnKind(path)) here.set(path, join(dir, inside))
    }
  }
  return here
}

/** The text of each of those among `files`, which are paths by the path a bundle has. */
export const sitesOwnTexts = (files: ReadonlyMap<string, string>): Map<string, string> =>
  new Map(
    [...files].flatMap(([path, file]) =>
      sitesOwnKind(path) ? [[path, readFileSync(file, 'utf8')]] : [],
    ),
  )

/** What a replace by a file with these texts leaves here; `schema` where it carries any. */
export const leavesHere = (
  config: CromboloConfig,
  file: ReadonlyMap<string, string>,
  schema: boolean,
): LeftHere[] => leftHere(sitesOwnTexts(sitesOwnHere(config, schema)), file)

/**
 * Story 1222: for a replace, the site's member types, user groups and workflows in place of the
 * file's, and which of them aren't the same. A file with no schema still has none.
 */
export function withSitesOwn(
  config: CromboloConfig,
  carried: CarriedSections,
): { carried: CarriedSections; left: LeftHere[] } {
  const here = sitesOwnHere(config, carriesSchema(carried.carries.schema))
  const files = new Map([...carried.files].filter(([path]) => !sitesOwnKind(path)))
  const theirs = new Map([...carried.files].filter(([path]) => sitesOwnKind(path)))
  for (const [path, file] of here) files.set(path, file)
  const carriedOf = (section: 'schema' | 'components') => {
    const paths = [
      ...(carried.carries[section] ?? []).filter((path) => !sitesOwnKind(path)),
      ...[...here.keys()].filter((path) => path.startsWith(`${BUNDLE_SECTIONS[section]}/`)),
    ]
    return paths.length > 0 || carried.carries[section] ? { [section]: paths.sort() } : {}
  }
  return {
    carried: {
      carries: { ...carried.carries, ...carriedOf('schema'), ...carriedOf('components') },
      files,
    },
    left: leftHere(sitesOwnTexts(here), sitesOwnTexts(theirs)),
  }
}

/**
 * What the site keeps in a replace that uses something the file lacks: `carried` is the file with
 * the site's own in it. None for a file with no schema, which is refused for that.
 */
export function neededByKept(
  config: CromboloConfig,
  file: CarriedSections,
  carried: CarriedSections,
): NeededHere[] {
  if (!carriesSchema(carried.carries.schema)) return []
  const kept = new Map([...carried.files].filter(([path, at]) => file.files.get(path) !== at))
  return neededHere(
    sitesOwnTexts(kept),
    (path) => carried.files.has(path),
    (path) => {
      const section = path.startsWith('schema/') ? 'schema' : 'components'
      const dir = section === 'schema' ? config.schemaDir : config.componentsDir
      const at = join(dir, withinSection(path, section))
      return existsSync(at) ? readFileSync(at, 'utf8') : undefined
    },
  )
}

/** The file on disk holding a carried path. */
const sourceOf = (carried: CarriedSections, path: string): string => {
  const file = carried.files.get(path)
  if (!file) throw new Error(`${path} is declared but was not read`)
  return file
}

const read = (carried: CarriedSections, path: string): string =>
  readFileSync(sourceOf(carried, path), 'utf8')

/** Read-only: what applying the carried sections here would do. */
export async function planSections(
  db: Db,
  config: CromboloConfig,
  carried: CarriedSections,
  options: SectionOptions = {},
): Promise<SectionPlan> {
  const sections = Object.keys(carried.carries) as BundleSection[]
  const files: SectionFile[] = []

  if (!options.withoutFiles) {
    for (const section of FILE_SECTIONS) {
      const destination = destinationOf(config, section)
      if (!destination) continue
      for (const path of carried.carries[section] ?? []) {
        if (options.withoutSchema && section === 'components' && isDefinitionKey(path)) continue
        const target = join(destination, withinSection(path, section))
        files.push({ path, target, action: actionFor(target, sourceOf(carried, path)) })
      }
    }
  }

  const schemaPaths = options.withoutSchema
    ? []
    : (carried.carries.schema ?? []).filter(
        (path) => !isCarriedWebhook(withinSection(path, 'schema')),
      )
  // Types, forms and workflows are files under components/ (stories 509, 527).
  const typePaths =
    options.withoutSchema || options.withoutFiles
      ? []
      : (carried.carries.components ?? []).filter(isDefinitionKey)
  if (!options.withoutSchema) {
    for (const path of schemaPaths) {
      const target = join(config.schemaDir, withinSection(path, 'schema'))
      files.push({ path, target, action: actionFor(target, sourceOf(carried, path)) })
    }
  }

  return {
    files,
    dictionaryItems: (carried.carries.dictionary ?? []).length,
    migrations: schemaPaths.filter(isMigration),
    schema:
      schemaPaths.length + typePaths.length > 0
        ? await checkSchemaOverlay(db, config, carried, schemaPaths, typePaths)
        : undefined,
    sections,
  }
}

/**
 * The schema check, run against a copy of the site's `schema/` with the
 * bundle's files laid over it.
 *
 * The site's directory is not written to: a check has to be able to say "this
 * would need data work" without having already changed the thing it is
 * reporting on.
 */
async function checkSchemaOverlay(
  db: Db,
  config: CromboloConfig,
  carried: CarriedSections,
  paths: readonly string[],
  types: readonly string[] = [],
): Promise<{ classification: string; findings: string[] }> {
  const root = mkdtempSync(join(tmpdir(), 'crombolo-schema-overlay-'))
  const overlay = join(root, 'schema')
  // The site's components' definitions with the bundle's types over them; views are not read.
  const components = types.length > 0 ? join(root, 'components') : config.componentsDir
  try {
    if (existsSync(config.schemaDir)) cpSync(config.schemaDir, overlay, { recursive: true })
    if (types.length > 0 && existsSync(config.componentsDir))
      cpSync(config.componentsDir, components, {
        recursive: true,
        filter: (source) => !/\.[cm]?[jt]sx$/i.test(source),
      })
    for (const [section, within, list] of [
      ['schema', overlay, paths],
      ['components', components, types],
    ] as const)
      for (const path of list) {
        const target = join(within, withinSection(path, section))
        mkdirSync(dirname(target), { recursive: true })
        writeFileSync(target, read(carried, path))
      }
    mkdirSync(overlay, { recursive: true })
    // The site's own migrations only: a check never imports a module the bundle brings.
    const report = await checkSchemaDirectory(
      db,
      { ...config, schemaDir: overlay, componentsDir: components },
      { nodeId: config.nodeId, revision: config.schemaRevision },
      { migrationsDir: config.schemaDir },
    )
    const carriedMigrations = paths.filter(isMigration).map((path) => withinSection(path, 'schema'))
    const findings = report.outstanding.map((finding) => finding.message)
    if (carriedMigrations.length > 0 && report.outstanding.length > 0)
      findings.push(
        `The bundle brings ${carriedMigrations.map((m) => `schema/${m}`).join(', ')}, which runs only at install, so this check could not count on it.`,
      )
    return { classification: report.classification, findings }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

export interface SectionResult {
  /** The files written, by the path they were written to. */
  written: string[]
  /** Those that replaced something, whose originals were kept. */
  replaced: string[]
  /** The schema sync's outcome, when the bundle carried schema. */
  schema: { action: string } | undefined
  dictionary: { imported: number; skipped: string[] } | undefined
}

/**
 * Applies the carried sections, structure first.
 *
 * Schema goes to `schema/` and is then synced — the same path a commit takes,
 * so an install cannot produce a database the files do not describe. Views land
 * before content is imported, because a node naming a template whose view is
 * absent arrives without one.
 */
export async function applySections(
  db: Db,
  config: CromboloConfig,
  carried: CarriedSections,
  options: SectionOptions & { backupDir?: string } = {},
): Promise<SectionResult> {
  const written: string[] = []
  const replaced: string[] = []
  const records: FileRecord[] = []
  const wrote: Record<string, WrittenFile> = {}

  /**
   * Writes one file, keeping what was there.
   *
   * The original is copied under its *bundle* path rather than its path on this
   * site, so a revert re-derives the destination through the same mapping — and
   * restores to where the file would go now, not where it went then.
   */
  const put = (target: string, source: string, bundlePath: string) => {
    const action = actionFor(target, source)
    if (action === 'overwrite' && options.backupDir) {
      const keep = join(options.backupDir, REPLACED_DIR, bundlePath)
      mkdirSync(dirname(keep), { recursive: true })
      copyFileSync(target, keep)
      replaced.push(target)
    }
    records.push({ path: bundlePath, action })
    const path = inSite(bundlePath)
    if (path && action !== 'unchanged')
      wrote[path] = { before: fileHash(target), after: fileHash(source) }
    mkdirSync(dirname(target), { recursive: true })
    copyFileSync(source, target)
    written.push(target)
  }

  const schemaPaths = options.withoutSchema ? [] : (carried.carries.schema ?? [])
  for (const path of schemaPaths)
    put(join(config.schemaDir, withinSection(path, 'schema')), sourceOf(carried, path), path)

  // Types, forms and workflows are code under components/, so they come with the files and need
  // the schema half too, as planSections counts them (stories 509, 527).
  const definitionPaths = (carried.carries.components ?? []).filter(isDefinitionKey)
  const placedDefinitions = options.withoutSchema || options.withoutFiles ? [] : definitionPaths
  if (!options.withoutFiles) {
    for (const section of FILE_SECTIONS) {
      const destination = destinationOf(config, section)
      if (!destination) continue
      for (const path of carried.carries[section] ?? []) {
        if (options.withoutSchema && section === 'components' && isDefinitionKey(path)) continue
        put(join(destination, withinSection(path, section)), sourceOf(carried, path), path)
      }
    }
  }

  let schema: { action: string } | undefined
  if (schemaPaths.length + placedDefinitions.length > 0) {
    const report = await syncSchemaDirectory(
      db,
      config,
      { nodeId: config.nodeId, revision: config.schemaRevision },
      { running: true },
    )
    schema = { action: report.action }
    // The store is the truth where there is one, as for a backoffice edit: the
    // next boot materialises it over this directory (story 106).
    if (config.schemaStore && (report.action === 'applied' || report.action === 'skipped-same'))
      await publishSchema(config.schemaStore, config.schemaDir)
  }

  let dictionary: SectionResult['dictionary']
  for (const path of carried.carries.dictionary ?? []) {
    const outcome = await importDictionaryUdt(db, read(carried, path))
    dictionary = {
      imported: (dictionary?.imported ?? 0) + outcome.imported,
      skipped: [...(dictionary?.skipped ?? []), ...outcome.skipped],
    }
  }

  // Written last: a record that exists means the files beside it are complete.
  if (options.backupDir && records.length > 0) {
    mkdirSync(options.backupDir, { recursive: true })
    noteWritten(options.backupDir, 'files', wrote)
    writeFileSync(join(options.backupDir, RECORD_FILE), `${JSON.stringify(records, null, 2)}\n`)
  }

  return { written, replaced, schema, dictionary }
}

/** Whether a bundle carries anything beyond its content. */
export const carriesSections = (carried: CarriedSections): boolean =>
  Object.keys(carried.carries).length > 0

/**
 * The files an install would replace, and so may not touch without being told
 * it may.
 *
 * Its own function rather than a condition inside the importer, because this is
 * the rule that stops an install destroying an editor's work: a stylesheet, a
 * template or a content type changed in the backoffice, on a site that may
 * have no git behind it. `unchanged` is not a replacement, and a declined
 * section never reaches the plan.
 */
export function replacementsNeedingPermission(
  plan: SectionPlan,
  options: SectionOptions = {},
): SectionFile[] {
  if (options.replaceFiles) return []
  return plan.files.filter((file) => file.action === 'overwrite')
}

/** A staging directory for an install's backups, before the run it belongs to exists. */
export function stageBackups(config: CromboloConfig): string {
  const dir = join(config.siteDir, RUN_BACKUP_DIR, `pending-${Date.now().toString(36)}`)
  mkdirSync(dir, { recursive: true })
  return dir
}

/**
 * Files an install replaced belong to the run that imported its content, and
 * the run id only exists once that import has happened — so the backups are
 * staged first and moved here afterwards.
 *
 * A staging directory that is never promoted is an install whose content was
 * refused after its files had landed. It is left where it is rather than
 * deleted: it holds the only copy of what was replaced.
 */
export function promoteBackups(
  config: CromboloConfig,
  staging: string,
  runId: string,
): string | undefined {
  if (!existsSync(join(staging, RECORD_FILE))) {
    rmSync(staging, { recursive: true, force: true })
    return undefined
  }
  const target = join(config.siteDir, RUN_BACKUP_DIR, runId)
  rmSync(target, { recursive: true, force: true })
  mkdirSync(dirname(target), { recursive: true })
  renameSync(staging, target)
  return target
}

export interface RestoredFiles {
  /** Files put back to what they were before the install. */
  restored: string[]
  /** Files the install created, and which reverting therefore removes. */
  removed: string[]
}

/** What a run's change says of a file: its text as the run left it, or that it holds none of it. */
export interface FileSaid {
  path: string
  after: string | null
}

/** Where undoing a run or, `again`, undoing that takes each file of the site's folders from. */
export function sectionPlaces(
  config: CromboloConfig,
  runId: string,
  again: boolean,
): (path: string) => FilePlace {
  const dir = join(config.siteDir, RUN_BACKUP_DIR, runId)
  const swapped = swappedSections(config, runId).length > 0
  const [before, taken] = [join(dir, REPLACED_DIR), join(dir, REVERTED_FILES_DIR)]
  return (path) => {
    const at = inSection(path)
    if (!at) throw new Error(`${path} is in none of the site’s folders`)
    const { section, inside } = at
    const root = destinationOf(config, section) as string
    const folders = swapped
      ? swapFolders(dir, section, again)
      : { from: again ? taken : before, to: again ? before : taken }
    const kept = swapped ? inside : join(BUNDLE_SECTIONS[section], inside)
    return {
      target: join(root, inside),
      from: join(folders.from, kept),
      to: join(folders.to, kept),
      root,
    }
  }
}

/** The files undoing a run, or `again` undoing that, would put back; `said` for a run before 0.118.0. */
export function sectionFilesBack(
  config: CromboloConfig,
  runId: string,
  again: boolean,
  said: readonly FileSaid[] = [],
): FileBack[] {
  const dir = join(config.siteDir, RUN_BACKUP_DIR, runId)
  const placeOf = sectionPlaces(config, runId, again)
  const written = writtenBy(dir, 'files')
  if (written)
    return Object.entries(written).flatMap(([path, { before, after }]) => {
      const { target, from } = placeOf(path)
      if (before !== null && !existsSync(from)) return []
      return [{ path, before, left: after, now: fileHash(target) }]
    })
  const files = filesKept(config, runId, again).flatMap((path) => {
    const { target, from } = placeOf(path)
    const [before, now] = [fileHash(from), fileHash(target)]
    return before === now ? [] : [{ path, before, now }]
  })
  return filesOfOldRun(files, said)
}

/** The files a run before 0.118.0 may have written: all of a folder it swapped in, or those it lists. */
function filesKept(config: CromboloConfig, runId: string, again: boolean): string[] {
  const dir = join(config.siteDir, RUN_BACKUP_DIR, runId)
  const swapped = swappedSections(config, runId)
  if (swapped.length > 0)
    return swapped.flatMap((section) => {
      const back = swapBack(dir, section, again)
      const here = destinationOf(config, section)
      if (!back || !here) return []
      return [...new Set([...filesUnder(back.from), ...filesUnder(here)])].map(
        (inside) => `${IN_SITE[section]}${inside}`,
      )
    })
  const record = join(dir, RECORD_FILE)
  if (!existsSync(record)) return []
  try {
    return (JSON.parse(readFileSync(record, 'utf8')) as FileRecord[]).flatMap((entry) => {
      const path = entry.action === 'unchanged' ? undefined : inSite(entry.path)
      const kept = again && !existsSync(join(dir, REVERTED_FILES_DIR, entry.path))
      return path && !kept ? [path] : []
    })
  } catch {
    return []
  }
}

/**
 * Of the files that differ from what a run before 0.118.0 found, those it wrote, with how it left
 * each where its change says. One its change could hold and doesn't came from somebody else.
 */
export function filesOfOldRun(
  files: ReadonlyArray<Omit<FileBack, 'left'>>,
  said: readonly FileSaid[],
): FileBack[] {
  const held = new Map(said.map(({ path, after }) => [path, after]))
  const leftOut = new Set(
    said.flatMap(({ path }) =>
      path.startsWith(LEFT_OUT_PREFIX) ? [inSite(path.slice(LEFT_OUT_PREFIX.length))] : [],
    ),
  )
  const tells = leftOut.size > 0 || said.some(({ path }) => inSection(path))
  return files.flatMap((file): FileBack[] => {
    const after = held.get(file.path)
    if (after !== undefined) return [{ ...file, left: textHash(after) }]
    // A replace took away what no change lists, and names none of it.
    const taken = file.now === null && !isListedSiteFile(file.path, null)
    return !tells || leftOut.has(file.path) || taken ? [{ ...file, left: undefined }] : []
  })
}

export interface RestoredFiles {
  /** Files put back to what they were before the install. */
  restored: string[]
  /** Files the install created, and which reverting therefore removes. */
  removed: string[]
}

/**
 * Puts back the files a run wrote or, `again`, what that took out (story 957), and leaves every
 * other file alone. With nothing told, those changed since stay (story 1139).
 */
export async function restoreSectionFiles(
  config: CromboloConfig,
  runId: string,
  again = false,
  progress = new RevertProgress('', undefined),
  { put }: Pick<FilesTold, 'put'> = filesTold(sectionFilesBack(config, runId, again), undefined),
): Promise<RestoredFiles> {
  if (foldersMoving(config, runId, progress).length > 0)
    return swapFoldersBack(config, runId, again, progress)
  return putFilesBack('files', put, sectionPlaces(config, runId, again), progress)
}

/** The folders an undo an earlier release began moves whole: it is finished as it was begun. */
export function foldersMoving(
  config: CromboloConfig,
  runId: string,
  progress: RevertProgress,
): BundleSection[] {
  const swapped = swappedSections(config, runId)
  return swapped.some((section) => progress.has(`taking ${section}`)) ? swapped : []
}

async function swapFoldersBack(
  config: CromboloConfig,
  runId: string,
  again: boolean,
  progress: RevertProgress,
): Promise<RestoredFiles> {
  const dir = join(config.siteDir, RUN_BACKUP_DIR, runId)
  const restored: string[] = []
  for (const section of swappedSections(config, runId)) {
    const destination = destinationOf(config, section)
    if (!destination) continue
    const { from, to } = swapFolders(dir, section, again)
    if (!progress.has(`taking ${section}`) && !swapBack(dir, section, again)) continue
    await progress.step(`taking ${section}`, () => rmSync(to, { recursive: true, force: true }))
    await progress.step(`taken ${section}`, () => moveContents(destination, to))
    await progress.step(`put ${section}`, () => moveContents(from, destination))
    restored.push(destination)
  }
  return { restored, removed: [] }
}

/**
 * The file sections an install will change here, asked before it moves anything.
 * The plan names what lands; a replace also takes out what the file lacks.
 */
export function changedFileSections(
  config: CromboloConfig,
  carried: CarriedSections,
  plan: SectionPlan | undefined,
  options: SectionOptions & { replace?: boolean },
): BundleSection[] {
  if (options.withoutFiles) return []
  const changed = new Set<BundleSection>()
  for (const file of plan?.files ?? []) {
    const section = sectionFor(file.path)
    if (section && FILE_SECTIONS.includes(section) && file.action !== 'unchanged')
      changed.add(section)
  }
  if (options.replace)
    for (const section of FILE_SECTIONS) {
      const dir = destinationOf(config, section) as string
      if (!existsSync(dir)) continue
      const kept = new Set(carried.carries[section] ?? [])
      for (const path of new Bun.Glob('**/*').scanSync({ cwd: dir, onlyFiles: true, dot: true }))
        if (!kept.has(`${BUNDLE_SECTIONS[section]}/${path.split(sep).join('/')}`)) {
          changed.add(section)
          break
        }
    }
  return [...changed]
}

/** The file sections of files by path in the site, for a revert to announce. */
export function fileSectionsOf(paths: readonly string[]): BundleSection[] {
  const sections = new Set(paths.flatMap((path) => inSection(path)?.section ?? []))
  return FILE_SECTIONS.filter((section) => sections.has(section))
}

/**
 * Tells every node the site's files changed (story 285): the only way a view,
 * a stylesheet or a public file reaches a node when the writer is another
 * process, on a folder no watcher sees. Signed so that the node that ran it, if
 * a node did, follows too. The files are in place by now, so a failure is said
 * rather than thrown.
 */
export async function announceFiles(
  db: Db,
  config: CromboloConfig,
  sections: readonly BundleSection[],
): Promise<void> {
  const by = `import:${config.nodeId}`
  try {
    if (sections.some((section) => section !== 'public'))
      await appendCacheInstruction(db, { kind: 'components', by })
    if (sections.includes('public')) await appendCacheInstruction(db, { kind: 'public-files', by })
  } catch (error) {
    logger('transfer').warning(
      'The files are in place, but the running nodes could not be told; restart them, or import again: {error}',
      { error: error instanceof Error ? error.message : String(error) },
    )
  }
}

/** The section a bundle path belongs to, by its leading directory. */
function sectionFor(path: string): BundleSection | undefined {
  if (path === `${BUNDLE_SECTIONS.dictionary}.udt`) return 'dictionary'
  const top = path.split('/')[0]
  for (const [section, dir] of Object.entries(BUNDLE_SECTIONS))
    if (top === dir) return section as BundleSection
  return undefined
}

/** Which sections an install staged, and where each one's current files went. */
interface SwapRecord {
  sections: readonly BundleSection[]
}

const SWAP_FILE = 'swap.json'
export const NEXT_DIR = 'next'
const PREVIOUS_DIR = 'previous'
const DICTIONARY_BEFORE = 'dictionary-before.udt'
/** What a revert takes out, for a revert of that to put back (story 957). */
const REVERTED_DIR = 'reverted'
const REVERTED_FILES_DIR = 'reverted-files'
const DICTIONARY_REVERTED = 'dictionary-reverted.udt'
const DICTIONARY_LEFT = 'dictionary-left.udt'

export interface StagedSections {
  /** The run's directory: staged files, then the swapped-out originals. */
  dir: string
  /** Each staged section's directory under `dir`. */
  next: Partial<Record<BundleSection, string>>
  /** The files the bundle brought, by where they will land. */
  written: string[]
  /**
   * The site's components, copied beside a staged schema that came without them, so
   * its imports resolve when it is read (story 507). Read only: never swapped in.
   */
  besideSchema?: string
  /** The site's folders as they were copied (story 1284). */
  copied: CopiedFiles
}

/** Where reverting a run takes a section's files from, and what it keeps those here in. */
function swapFolders(dir: string, section: BundleSection, again: boolean) {
  const previous = join(dir, PREVIOUS_DIR, section)
  const reverted = join(dir, REVERTED_DIR, section)
  return again ? { from: reverted, to: previous } : { from: previous, to: reverted }
}

/** The same, or undefined where it leaves the section's files as they are. */
function swapBack(dir: string, section: BundleSection, again: boolean) {
  const { from, to } = swapFolders(dir, section, again)
  // Swapped already, as before 0.117.0 a revert of a revert left the files: not emptied.
  return !holdsAny(from) && holdsAny(to) ? undefined : { from, to }
}

/**
 * Story 1041: the site's definitions as putting `files` back leaves them, in copies to read before
 * it does. Beside each other under the run's folder, as a staged install's are.
 */
export function definitionsReverted(
  config: CromboloConfig,
  runId: string,
  again: boolean,
  files: readonly FileBack[],
): { config: CromboloConfig; close: () => void } {
  const placeOf = sectionPlaces(config, runId, again)
  const dir = mkdtempSync(join(config.siteDir, RUN_BACKUP_DIR, runId, 'asked-'))
  const close = () => rmSync(dir, { recursive: true, force: true })
  try {
    const next: StagedSections['next'] = {}
    for (const section of ['schema', 'components'] as const) {
      const here = destinationOf(config, section)
      if (!here) continue
      const copy = join(dir, section)
      mkdirSync(copy)
      if (existsSync(here)) cpSync(here, copy, { recursive: true })
      for (const { path, before } of files) {
        const at = inSection(path)
        if (at?.section !== section) continue
        const target = join(copy, at.inside)
        if (before === null) rmSync(target, { force: true })
        else {
          mkdirSync(dirname(target), { recursive: true })
          copyFileSync(placeOf(path).from, target)
        }
      }
      next[section] = copy
    }
    return { config: stagedConfig(config, { dir, next, written: [], copied: {} }), close }
  } catch (error) {
    close()
    throw error
  }
}

const holdsAny = (dir: string) => existsSync(dir) && readdirSync(dir).length > 0

/** What is copied to another file system and not all there yet, and what is there and not all gone. */
const COPYING = '.crombolo-copying'
const COPIED = '.crombolo-copied'

/**
 * Moves what a directory holds, not the directory: a site's folders can be
 * mount points, which cannot be renamed. A move across file systems copies.
 * Stopped anywhere and done again, it moves the rest (story 1064).
 */
function moveContents(from: string, to: string): void {
  if (!existsSync(from)) return
  mkdirSync(to, { recursive: true })
  for (const entry of readdirSync(from)) {
    const source = join(from, entry)
    if (entry.endsWith(COPIED)) {
      rmSync(source, { recursive: true, force: true })
      continue
    }
    const target = join(to, entry)
    rmSync(target, { recursive: true, force: true })
    try {
      renameSync(source, target)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error
      const copy = `${target}${COPYING}`
      rmSync(copy, { recursive: true, force: true })
      cpSync(source, copy, { recursive: true })
      renameSync(copy, target)
      renameSync(source, `${source}${COPIED}`)
      rmSync(`${source}${COPIED}`, { recursive: true, force: true })
    }
  }
}

/** What git needs to keep an empty folder: a site's, never carried in a file, so a replace keeps it. */
export const FOLDER_KEEPER = '.gitkeep'

/** Every folder keeper under `dir`, by its path within it. */
function folderKeepers(dir: string): string[] {
  if (!existsSync(dir)) return []
  return [...new Bun.Glob(`**/${FOLDER_KEEPER}`).scanSync({ cwd: dir, onlyFiles: true, dot: true })]
}

function keepFolderKeepers(destination: string, next: string): void {
  for (const path of folderKeepers(destination)) {
    const target = join(next, path)
    if (existsSync(target)) continue
    mkdirSync(dirname(target), { recursive: true })
    copyFileSync(join(destination, path), target)
  }
}

/** Story 708: a carried file in `schema/webhooks/`, which no copy of the site takes. Pure. */
const isCarriedWebhook = (inside: string) => inside.replaceAll('\\', '/').startsWith('webhooks/')

/** Story 708: a replace leaves the site's own `schema/webhooks/` as it was. */
function keepWebhookFiles(destination: string, next: string): void {
  const own = join(destination, 'webhooks')
  if (existsSync(own)) cpSync(own, join(next, 'webhooks'), { recursive: true })
}

/**
 * Stage, the first of an install's three phases (story 105): every carried
 * section written into a copy under the run's directory, the site untouched.
 *
 * Overlaid, a staged section is the site's directory with the bundle's files
 * laid over it, and only a section the bundle carries is staged. Replacing, a
 * staged section is the bundle's files alone, and every section is staged — so
 * what the file does not have is gone once the copies swap in.
 */
export function stageSections(
  config: CromboloConfig,
  carried: CarriedSections,
  options: SectionOptions & { replace?: boolean },
  dir: string,
): StagedSections {
  const staged: StagedSections = { dir, next: {}, written: [], copied: {} }
  for (const section of ['schema', ...FILE_SECTIONS] as BundleSection[]) {
    if (section === 'schema' ? options.withoutSchema : options.withoutFiles) continue
    const destination = destinationOf(config, section)
    if (!destination) continue
    const paths = carried.carries[section] ?? []
    if (!options.replace && paths.length === 0) continue
    const next = join(dir, NEXT_DIR, section)
    mkdirSync(next, { recursive: true })
    if (!options.replace && existsSync(destination)) cpSync(destination, next, { recursive: true })
    staged.copied[section] = hashesUnder(options.replace ? destination : next)
    for (const path of paths) {
      const inside = withinSection(path, section)
      if (section === 'schema' && isCarriedWebhook(inside)) continue
      const target = join(next, inside)
      mkdirSync(dirname(target), { recursive: true })
      copyFileSync(sourceOf(carried, path), target)
      staged.written.push(join(destination, inside))
    }
    if (options.replace) keepFolderKeepers(destination, next)
    if (options.replace && section === 'schema') keepWebhookFiles(destination, next)
    staged.next[section] = next
  }
  const components = destinationOf(config, 'components')
  if (staged.next.schema && !staged.next.components && components && existsSync(components)) {
    staged.besideSchema = join(dir, NEXT_DIR, 'components')
    cpSync(components, staged.besideSchema, { recursive: true })
  }
  return staged
}

/** Settles what a sync reads of them, before it does; the other folders are settled at the swap. */
export function settleDefinitions(
  config: CromboloConfig,
  staged: StagedSections,
  replace: boolean,
): Pick<SettledFiles, 'copied' | 'stayed'> {
  const sections = (['schema', 'components'] as const).filter((section) => staged.next[section])
  const settled = settleStaged(config, staged.dir, sections, { copied: staged.copied, replace })
  staged.copied = settled.copied
  if (staged.besideSchema) {
    rmSync(staged.besideSchema, { recursive: true, force: true })
    cpSync(config.componentsDir, staged.besideSchema, { recursive: true })
  }
  return settled
}

/** A config whose section directories are the staged copies, for the sync inside the transaction. */
export function stagedConfig(config: CromboloConfig, staged: StagedSections): CromboloConfig {
  return {
    ...config,
    schemaDir: staged.next.schema ?? config.schemaDir,
    componentsDir: staged.next.components ?? staged.besideSchema ?? config.componentsDir,
    stylesheetsDir: staged.next.styles ?? config.stylesheetsDir,
    scriptsDir: staged.next.scripts ?? config.scriptsDir,
    publicDir: staged.next.public ?? config.publicDir,
  }
}

/**
 * Swap, the third phase, once the transaction has committed: each staged
 * section moves into place and what it replaces is kept under the run, for its
 * revert.
 */
export async function swapStaged(
  config: CromboloConfig,
  dir: string,
  sections: readonly BundleSection[],
  progress: RevertProgress,
): Promise<void> {
  if (sections.length === 0) return
  for (const section of sections) {
    const destination = destinationOf(config, section) as string
    await progress.step(`took ${section}`, () =>
      moveContents(destination, join(dir, PREVIOUS_DIR, section)),
    )
    await progress.step(`put ${section}`, () =>
      moveContents(join(dir, NEXT_DIR, section), destination),
    )
  }
  rmSync(join(dir, NEXT_DIR), { recursive: true, force: true })
  writeFileAtomic(
    join(dir, SWAP_FILE),
    `${JSON.stringify({ sections } satisfies SwapRecord, null, 2)}\n`,
  )
}

/** Each folder's files by their hashes, as an import copied them. */
export type CopiedFiles = Partial<Record<BundleSection, Record<string, FileHash>>>

const hashesUnder = (dir: string): Record<string, FileHash> =>
  Object.fromEntries(filesUnder(dir).map((inside) => [inside, fileHash(join(dir, inside))]))

export interface SettledFiles {
  /** The site's folders as they are now, for the next to compare with. */
  copied: CopiedFiles
  /** What was changed since and stays, where the import would have it otherwise, by path in the site. */
  stayed: string[]
  /** Whether anything was changed since. */
  changed: boolean
  /** Each file the swap changes, as it is and as it will be. */
  files: Record<string, WrittenFile>
}

/** Story 1284: lays over the staged folders what was changed in the site's own since they were copied. */
export function settleStaged(
  config: CromboloConfig,
  dir: string,
  sections: readonly BundleSection[],
  { copied, replace }: { copied?: CopiedFiles | undefined; replace: boolean },
): SettledFiles {
  const settled: SettledFiles = { copied: { ...copied }, stayed: [], changed: false, files: {} }
  for (const section of sections) {
    const [here, next] = [destinationOf(config, section) as string, join(dir, NEXT_DIR, section)]
    const [now, staged] = [hashesUnder(here), hashesUnder(next)]
    // An earlier release noted none: its import goes in as it was staged.
    const were = copied?.[section] ?? now
    settled.copied[section] = now
    for (const inside of new Set([were, now, staged].flatMap(Object.keys))) {
      const is = now[inside] ?? null
      const file = { copied: were[inside] ?? null, now: is, next: staged[inside] ?? null }
      const path = `${IN_SITE[section]}${inside}`
      const fate = sinceCopied(file, replace)
      if (fate === 'import') {
        if (is !== file.next) settled.files[path] = { before: is, after: file.next }
        continue
      }
      settled.changed = true
      if (fate === 'named') settled.stayed.push(path)
      if (is === file.next) continue
      if (is === null) takeAway(join(next, inside), next)
      else copyInto(join(here, inside), join(next, inside))
    }
  }
  return settled
}

/** The path a bundle has a file of the site by. */
export function inBundle(path: string): string {
  const at = inSection(path)
  return at ? `${BUNDLE_SECTIONS[at.section]}/${at.inside}` : path
}

/** Whether any of the site's folders has begun to go, so that what is in them says nothing any more. */
export const swapBegun = (
  dir: string,
  sections: readonly BundleSection[],
  progress: RevertProgress,
): boolean =>
  sections.some(
    (section) => progress.has(`took ${section}`) || existsSync(join(dir, PREVIOUS_DIR, section)),
  )

/** Story 789: the site's files as folders taking their place would leave them, those that differ. */
function sectionWrites(
  config: CromboloConfig,
  next: Partial<Record<BundleSection, string>>,
): FileWrite[] {
  const textOf = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : null)
  return (Object.entries(LISTED_AS) as [BundleSection, string][]).flatMap(([section, prefix]) => {
    const [here, dir] = [destinationOf(config, section), next[section]]
    if (!here || !dir) return []
    return [...new Set([...filesUnder(here), ...filesUnder(dir)])].flatMap((inside) => {
      const [before, after] = [textOf(join(here, inside)), textOf(join(dir, inside))]
      return before === after ? [] : [{ path: `${prefix}${inside}`, before, after }]
    })
  })
}

/** Story 789: the files a staged install writes, before it does. */
export const stagedWrites = (config: CromboloConfig, staged: StagedSections): FileWrite[] =>
  sectionWrites(config, staged.next)

/** Story 789: what putting `files` back writes, before it does. */
export function revertWrites(
  config: CromboloConfig,
  runId: string,
  again: boolean,
  files: readonly FileBack[],
): FileWrite[] {
  const placeOf = sectionPlaces(config, runId, again)
  return files.flatMap(({ path, before, now }) => {
    if (inSection(path)?.section === 'public') return []
    const { target, from } = placeOf(path)
    return [
      {
        path,
        before: now === null ? null : readFileSync(target, 'utf8'),
        after: before === null ? null : readFileSync(from, 'utf8'),
      },
    ]
  })
}

/** Of a run's dictionary: as it found it, as its revert found it, and as the last of them left it. */
export type KeptDictionary = 'before' | 'reverted' | 'left'

const DICTIONARY_FILES: Record<KeptDictionary, string> = {
  before: DICTIONARY_BEFORE,
  reverted: DICTIONARY_REVERTED,
  left: DICTIONARY_LEFT,
}

export function keepDictionary(dir: string, udt: string, as: KeptDictionary): void {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, DICTIONARY_FILES[as]), udt)
}

/** One a run kept, when it kept one. */
export function keptDictionary(
  config: CromboloConfig,
  runId: string,
  as: KeptDictionary,
): string | undefined {
  const file = join(config.siteDir, RUN_BACKUP_DIR, runId, DICTIONARY_FILES[as])
  return existsSync(file) ? readFileSync(file, 'utf8') : undefined
}

/** Whether a run swapped whole sections, so that reverting it swaps them back. */
export function swappedSections(config: CromboloConfig, runId: string): BundleSection[] {
  const file = join(config.siteDir, RUN_BACKUP_DIR, runId, SWAP_FILE)
  if (!existsSync(file)) return []
  try {
    return [...(JSON.parse(readFileSync(file, 'utf8')) as SwapRecord).sections]
  } catch {
    return []
  }
}

/** Moves a staging directory to be the run's, once the run exists. */
export function promoteStaged(config: CromboloConfig, dir: string, runId: string): string {
  const target = join(config.siteDir, RUN_BACKUP_DIR, runId)
  rmSync(target, { recursive: true, force: true })
  mkdirSync(dirname(target), { recursive: true })
  renameSync(dir, target)
  return target
}

/**
 * The components a run wrote into the site's `components/` (story 312): an
 * extension's, copied before its components stayed in its package. A run that
 * swapped the whole folder in names the folder.
 */
export function componentsWritten(config: CromboloConfig, runId: string): string[] {
  if (swappedSections(config, runId).includes('components')) return ['components/']
  const record = join(config.siteDir, RUN_BACKUP_DIR, runId, RECORD_FILE)
  if (!existsSync(record)) return []
  try {
    return (JSON.parse(readFileSync(record, 'utf8')) as FileRecord[])
      .filter((entry) => entry.action !== 'unchanged' && entry.path.startsWith('components/'))
      .map((entry) => entry.path)
      .sort()
  } catch {
    return []
  }
}

/**
 * Story 492: the page and media types the site would hold once the bundle's definitions are in:
 * its own with the bundle's over them, or the bundle's alone for a replace.
 */
export function typesAfter(
  config: CromboloConfig,
  carried: CarriedSections,
  input: { replace?: unknown; withoutSchema?: boolean },
): Pick<CheckOptions, 'typesAfter' | 'mediaTypesAfter'> {
  // Types, forms and workflows are files under components/ (stories 509, 527).
  const types = (carried.carries.components ?? []).filter(isDefinitionKey)
  const paths = carried.carries.schema ?? []
  if (paths.length + types.length === 0 || input.withoutSchema) return {}
  const root = mkdtempSync(join(tmpdir(), 'crombolo-types-after-'))
  const dir = join(root, 'schema')
  const components = join(root, 'components')
  try {
    if (!input.replace && existsSync(config.schemaDir))
      cpSync(config.schemaDir, dir, { recursive: true })
    if (!input.replace && existsSync(config.componentsDir))
      cpSync(config.componentsDir, components, {
        recursive: true,
        filter: (source) => !/\.[cm]?[jt]sx$/i.test(source),
      })
    for (const [section, within, list] of [
      ['schema', dir, paths],
      ['components', components, types],
    ] as const)
      for (const path of list) {
        const target = join(within, withinSection(path, section))
        mkdirSync(dirname(target), { recursive: true })
        copyFileSync(sourceOf(carried, path), target)
      }
    const { set } = loadSchemaDirectory(dir, { componentsDir: components })
    const placing = (list: typeof set.contentTypes) =>
      new Map(
        list.map((type) => [
          type.alias,
          { name: type.name, allowAtRoot: type.allowAtRoot, allowChildren: type.allowChildren },
        ]),
      )
    const varying = (type: (typeof set.contentTypes)[number]) =>
      new Set(effectiveProperties(set, type).flatMap((p) => (p.variesByCulture ? p.alias : [])))
    const placed = placing(set.mediaTypes ?? [])
    return {
      typesAfter: placing(set.contentTypes),
      mediaTypesAfter: new Map(
        (set.mediaTypes ?? []).flatMap((type) => {
          const at = placed.get(type.alias)
          return at
            ? [[type.alias, type.variesByCulture ? { ...at, varying: varying(type) } : at] as const]
            : []
        }),
      ),
    }
  } catch {
    // Definitions that do not read are the import's to refuse; placement is asked of the site's.
    return {}
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

const LISTED_AS: Partial<Record<BundleSection, string>> = {
  schema: 'schema/',
  components: 'components/',
  styles: 'stylesheets/',
  scripts: 'scripts/',
}

/** The same, with the folder no list holds. */
const IN_SITE: Partial<Record<BundleSection, string>> = { ...LISTED_AS, public: 'public/' }

/** The folder a file of the site is in, by its path there. */
function inSection(path: string): { section: BundleSection; inside: string } | undefined {
  for (const [section, prefix] of Object.entries(IN_SITE) as [BundleSection, string][])
    if (path.startsWith(prefix)) return { section, inside: path.slice(prefix.length) }
  return undefined
}

/** A bundle's path, as the site has it. */
function inSite(path: string): string | undefined {
  const section = sectionFor(path)
  const prefix = section && IN_SITE[section]
  return prefix ? `${prefix}${withinSection(path, section)}` : undefined
}

/** The same with the site's code; undefined for what is no file of a bundle's. */
export function placeInSite(path: string): { part: FilesPart; path: string } | undefined {
  if (path.startsWith(`${CODE_DIR}/`))
    return { part: 'code', path: path.slice(`${CODE_DIR}/`.length) }
  const at = inSite(path)
  return at === undefined ? undefined : { part: 'files', path: at }
}

/**
 * Story 492: the files an install changed that the site's list does not hold, so its
 * change does not carry them: public files, and a file of a kind or size the list leaves out.
 * Asked while they are staged, before they are swapped in.
 */
export function leftOutOfChange(
  plan: SectionPlan | undefined,
  staged: StagedSections,
): SectionFile[] {
  return (plan?.files ?? []).filter((file) => {
    if (file.action === 'unchanged') return false
    const section = sectionFor(file.path)
    if (!section || section === 'dictionary') return false
    const prefix = LISTED_AS[section]
    if (!prefix) return true
    const next = staged.next[section]
    const from = next ? join(next, withinSection(file.path, section)) : file.target
    const text = existsSync(from) ? readFileSync(from, 'utf8') : null
    return !isListedSiteFile(`${prefix}${withinSection(file.path, section)}`, text)
  })
}
