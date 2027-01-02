/**
 * Checking and installing a bundle's content half, against a database the
 * caller holds. `docs/bundles.md`, "Installing one".
 *
 * A bundle is an npm package; what it installs is the `bundle.json` payload its
 * `crombolo.content` names. It is found either as a dependency the site
 * declares, by package name, or as a package directory applied in place, which
 * is how an environment's export arrives. A bare payload with no package around
 * it is refused, so there is one kind of bundle and not two.
 *
 * This lives in the server rather than the CLI so the backoffice can install
 * with the connection it already has: the CLI's `content check` and
 * `content import` open a database and call these.
 */

import { existsSync, readFileSync, rmSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import {
  type BundlePackage,
  type BundleType,
  discoverBundles,
  isDirectory,
  PAYLOAD_MANIFEST,
  peerRangeProblem,
  readBundlePackage,
  readPackageJson,
} from '@crombolo/backoffice-host/registry'
import { MAIN_MERGE_ONLY_WORDS } from '@crombolo/content'
import { normaliseUuid, ObjectTypes, reached, type WorkflowKind } from '@crombolo/core'
import {
  AccessPageError,
  allSchemaStates,
  answersByNode,
  ChangeRepository,
  currentSchemaState,
  type Db,
  DictionaryRepository,
  describeRefFailure,
  EXTENSION_TYPE_KINDS,
  ExtensionItemRepository,
  type Finding,
  familyOf,
  holdingEveryItem,
  inBinAt,
  LanguageRepository,
  LEFT_OUT_PREFIX,
  Locks,
  NodeRepository,
  type NodeRow,
  readWorkflows,
  recordInLedger,
  resolveNodeRef,
  TransferAnswerRepository,
  TransferRunRepository,
  TrustedSignerRepository,
  typesThere,
  WorkspaceRefusedError,
  writeReport,
} from '@crombolo/data'
import {
  holdingWhatChanges,
  loadSchemaDirectory,
  type RemovedInUse,
  type SyncReport,
} from '@crombolo/schema'
import {
  type AnswersGiven,
  answersInBundle,
  answersInVain,
  BlobChangedError,
  BUNDLE_SECTIONS,
  type BundleSection,
  type CheckOptions,
  type ContentSet,
  checkBundle,
  checkedBlob,
  type ImportResult,
  importBundle,
  isPackageName,
  type LoadedBundle,
  loadedAgain,
  loadResolutions,
  mediaOwnershipProblems,
  mergeResolutions,
  type NodeResolutions,
  openBundle,
  placeInBin,
  placeNamed,
  REPLACED_HERE,
  type Resolution,
  type RevertOptions,
  type RevertResolution,
  rehearsePublish,
  SealedFileError,
  type TransferCheck,
  WrongPassphraseError,
  writeResolutions,
} from '@crombolo/transfer'
import { recordAudit } from './adapters/audit.ts'
import { heldDictionary } from './adapters/workspace-dictionary.ts'
import { type BackupResult, backupBefore } from './backup.ts'
import {
  type CodeInstall,
  type CodeRevert,
  codeChanges,
  codeHere,
  planCode,
  revertCode,
  stageCode,
} from './bundle-code-install.ts'
import {
  keepMedia,
  mediaApart,
  mediaAsHere,
  mediaBack,
  notePut,
  planMedia,
  restoreMedia,
  revertMedia,
} from './bundle-media-files.ts'
import {
  announceFiles,
  type CarriedSections,
  type CoveredFile,
  carriedSections,
  carriesSections,
  changedFileSections,
  componentChanges,
  definitionsReverted,
  type FileAction,
  fileSectionsOf,
  foldersMoving,
  groupChanges,
  type KeptDictionary,
  keepCoveredFiles,
  keepDictionary,
  keptDictionary,
  leftOutOfChange,
  migrationChanges,
  planSections,
  type RestoredFiles,
  RUN_BACKUP_DIR,
  replacementsNeedingPermission,
  restoreSectionFiles,
  revertWrites,
  type SectionFile,
  type SectionOptions,
  type SectionPlan,
  type SectionResult,
  type StagedSections,
  sectionPlaces,
  settleDefinitions,
  stageBackups,
  stagedConfig,
  stagedWrites,
  stageSections,
  stylesheetCodeChanges,
  swappedSections,
  typesAfter,
} from './bundle-sections.ts'
import { SITE_DICTIONARY, siteFileKey } from './change-transfer.ts'
import { importingConfig } from './code-taken.ts'
import { type CromboloConfig, VERSION } from './config.ts'
import { failedAfter } from './cut-short-words.ts'
import { isDefinitionKey, isWorkflowKey } from './definition-tree.ts'
import { definitionsOvertaken, definitionsWritten } from './definitions-waiting.ts'
import { dictionaryToUdt, importDictionaryUdt, writeDictionaryUdt } from './dictionary-transfer.ts'
import { DICTIONARY_SUBJECT, dictionaryFinding, dictionaryUndo } from './dictionary-undo.ts'
import { extensionLeftOut } from './extension-left-out.ts'
import {
  extensionInstallProblem,
  placeExtensionRoot,
  recordExtensionItems,
  typePathsOf,
} from './extension-root.ts'
import { GROUPS_NEED_ADMINISTRATOR } from './group-files.ts'
import type { FilesDeleted, FileToDelete } from './import-deletes.ts'
import {
  afterFailure,
  covering,
  finishImport,
  heldBeside,
  type ImportToFinish,
  importCleared,
  importCutShort,
  importStayed,
  leaveImport,
  neverWhole,
  noteImport,
  noteSettled,
  planImport,
  swapImport,
  wholeFolders,
} from './import-finish.ts'
import { heldFor, holdsAnImport, languagesFirst } from './import-held.ts'
import { bringsOf } from './import-overtaken.ts'
import {
  type ImportStageOutcome,
  ImportStagingRefused,
  type ImportToStage,
  type KeepingEdits,
  type StagedImport,
} from './import-staging.ts'
import { writtenToMain } from './import-to-main.ts'
import { workflowsCovering } from './kinds-in-main.ts'
import { logger } from './logging.ts'
import { settleMain } from './main-settled.ts'
import { mediaStoreFor, placeBlobs } from './media-files.ts'
import { type MembersSource, MembersSourceError, membersSourceFor } from './members-remote.ts'
import { type MissingLanguage, missingLanguages } from './missing-languages.ts'
import { type ProvenanceResult, provenanceProblem, verifyProvenance } from './provenance.ts'
import type { AskedOfRevert } from './revert-asked.ts'
import {
  askedOfFiles,
  filesAt,
  filesInStep,
  filesOfRevert,
  keepingTypesInUse,
  unfiledTypes,
} from './revert-files.ts'
import { RevertProgress, revertFinished } from './revert-progress.ts'
import { anythingScheduled, filesInTheWay } from './scheduled-in-main.ts'
import { componentAliasesIn, syncSchemaDirectory } from './schema.ts'
import { publishSchema } from './schema-store.ts'
import { sensitiveFieldsAsked } from './sensitive-in-files.ts'
import type { SiteDataApplied } from './site-data.ts'
import { siteFileSourceFor } from './site-file-source.ts'
import {
  importHadNothing,
  markRunPending,
  reconcileSiteFiles,
  unmarkRunPending,
} from './site-files.ts'
import {
  NO_SCHEMA,
  pruneSite,
  type ReplaceMode,
  recordPruned,
  replacingWith,
  requiresProblems,
} from './site-replace.ts'
import { type SiteBundleTrust, siteBundleTrust, vouchedTrust } from './site-trust.ts'
import { type LeftHere, neededSaid } from './sites-own.ts'
import { keepsImport, staysAfter } from './type-used-since.ts'
import { type CoveredPage, coveredInSet, workflowKindOfFile } from './workspace-requests.ts'
import { changeFileProblem, MEMBER_TYPE_PLACE, WORKFLOW_PLACE } from './workspace-schema.ts'
import {
  type FileBack,
  type FilesTold,
  fileFindings,
  filesAsked,
  filesTold,
  notePutBack,
} from './written-files.ts'

/** The trees a content selector or placement may name. */

export const CONTENT_OBJECT_TYPES = [
  ObjectTypes.Document,
  ObjectTypes.Media,
  ObjectTypes.Element,
  ObjectTypes.ElementContainer,
]

/** A refusal the caller should read: nothing was written. */
export class CommandError extends Error {
  constructor(
    message: string,
    readonly problems: string[] = [],
  ) {
    super(message)
  }
}

/** The bundle is encrypted, and the passphrase given does not open it, or none was. */
export class PassphraseError extends CommandError {}

export interface BundleSummary {
  id: string
  from: string
  schemaVersion: string
  schemaRevision: string
  snapshot: string
  nodes: number
  blobsCarried: number
  blobBytes: number
  /** The package the payload came in. */
  package: { name: string; version: string }
  /** The site's code the package carries, which an import leaves alone (story 192). */
  carriesCode: boolean
  /**
   * Story 731, a whole site: how many changes its site held, which an import holds too; null
   * where the file does not say, as one made before 0.108.0 does not.
   */
  changes?: number | null
}

/** A bundle found and read: its package, and the payload inside it. */
export interface ResolvedBundle {
  package: BundlePackage
  /** Where the `bundle.json` payload is. */
  payloadDir: string
  /** Whether it was found as one of the site's dependencies rather than a directory. */
  dependency: boolean
  /** The package's directory. */
  directory: string
  set: ContentSet
  blobs: ReadonlyMap<string, string>
  /** The sections it carries beyond its content; empty for a content-only bundle. */
  carried: CarriedSections
  /** A carried media file's bytes as exported: opened, when the bundle sealed them. */
  openBlob: (key: string, bytes: Uint8Array) => Uint8Array
  /** Its files as they were read and checked, for whoever reads it next. */
  loaded: LoadedBundle
}

/** Where a package directory or a dependency's name points, before anything is read. */
function locate(target: string, siteDir: string): { directory: string; dependency: boolean } {
  const path = resolve(target)
  if (isDirectory(path)) return { directory: path, dependency: false }
  if (!isPackageName(target))
    throw new CommandError(`${target} is neither a directory nor a package name.`)
  const declared = discoverBundles(siteDir)
  const found = declared.bundles.find((bundle) => bundle.packageName === target)
  if (found) return { directory: found.directory, dependency: true }
  const broken = declared.problems.find((problem) => problem.packageName === target)
  if (broken)
    throw new CommandError(`${target} is not a valid bundle; nothing was read.`, broken.problems)
  throw new CommandError(
    `${target} is not a bundle this site depends on. Add it with \`bun add ${target}\`, or name a package directory.`,
  )
}

/**
 * The bundle a path or a package name names, read whole, or a refusal: a
 * half-copied bundle must never be checked as though complete.
 */
export function readBundle(
  target: string,
  siteDir: string,
  passphrase?: string,
  options: {
    expects?: BundleType
    /** The bundle as read before: its files are read again only if they are not the same. */
    before?: ResolvedBundle
  } = {},
): ResolvedBundle {
  const { directory, dependency } = locate(target, siteDir)
  const json = readPackageJson(join(directory, 'package.json'))
  if (!json) {
    if (existsSync(join(directory, PAYLOAD_MANIFEST)))
      throw new CommandError(
        `${target} is a bare ${PAYLOAD_MANIFEST} with no package.json. Every bundle is an npm package: ` +
          `a package.json whose "crombolo" field names the payload directory, with the payload under content/.`,
      )
    throw new CommandError(`${target} has no package.json, so it is not a bundle.`)
  }
  const read = readBundlePackage(directory)
  if (!read.bundle)
    throw new CommandError(
      `${target} is not a valid bundle; nothing was read from it.`,
      read.problems.length > 0 ? read.problems : ['its package.json has no "crombolo" field'],
    )
  const pkg = read.bundle
  // One way in for each kind (story 306): a site package is applied from a file,
  // an extension installed as a dependency.
  if (pkg.bundleType === 'site' && dependency)
    throw new CommandError(
      `${pkg.packageName} is a site package, which is applied to a site with \`crombolo site apply\`, never installed as a dependency.`,
    )
  // Stories 477, 479: a members or users file is read by its own import alone, whatever else is asked.
  const peopleFile = pkg.bundleType === 'members' || pkg.bundleType === 'users'
  if (
    (options.expects && pkg.bundleType !== options.expects) ||
    (peopleFile && options.expects !== pkg.bundleType)
  )
    throw new CommandError(
      pkg.bundleType === 'site'
        ? `${target} is a site package: apply it with \`crombolo site apply\`.`
        : peopleFile
          ? `${target} is a ${pkg.bundleType} file: apply it with \`crombolo ${pkg.bundleType} import\`.`
          : options.expects === 'members' || options.expects === 'users'
            ? `${target} is not a ${options.expects} file: one is written by \`crombolo ${options.expects} export\`.`
            : `${target} is an extension: install it with \`crombolo extension install\`.`,
    )
  if (!pkg.contentDir)
    throw new CommandError(
      `${pkg.packageName} carries no content to install: its manifest names no "content".`,
    )
  const peer = peerRangeProblem(pkg, VERSION)
  if (peer) throw new CommandError(`${pkg.packageName} cannot be installed here: ${peer}.`)

  const loaded = loadedAgain(pkg.contentDir, options.before?.loaded)
  const problems = loaded.problems.map((problem) => `${problem.file}: ${problem.message}`)
  if (!loaded.set || problems.length > 0)
    throw new CommandError(
      'The bundle is incomplete or damaged; nothing was read from it.',
      problems,
    )
  // Story 478: a site file or extension never carries people; one written before that does is
  // refused, as nothing would apply them, and they move in their own files.
  if (!peopleFile && loaded.set.manifest.people)
    throw new CommandError(
      `${target} carries members or users, which a site file no longer may. Export the site again, and move its people with \`crombolo members export\` and \`crombolo users export\`.`,
    )
  // Opened only when given the passphrase: without one the set stays sealed,
  // and the check says what it needs rather than comparing what it cannot read.
  let opened: ReturnType<typeof openBundle> = {
    set: loaded.set,
    people: undefined,
    siteData: undefined,
    openBlob: (key, bytes) => checkedBlob(loaded, key, bytes),
  }
  if (passphrase !== undefined && passphrase !== '')
    try {
      opened = openBundle(loaded, passphrase)
    } catch (error) {
      if (error instanceof WrongPassphraseError)
        throw new PassphraseError(
          'The passphrase does not open this bundle; nothing was read from it.',
        )
      if (error instanceof SealedFileError)
        throw new CommandError('The bundle is damaged; nothing was read from it.', [error.message])
      throw error
    }
  // Story 490: once its values are open, each media file is held to the item that names it.
  if (loaded.set.sealed && !opened.set.sealed) {
    const strays = mediaOwnershipProblems(opened.set)
    if (strays.length > 0)
      throw new CommandError(
        'The bundle is incomplete or damaged; nothing was read from it.',
        strays.map((p) => `${p.file}: ${p.message}`),
      )
  }
  return {
    package: pkg,
    payloadDir: pkg.contentDir,
    dependency,
    directory,
    set: opened.set,
    blobs: loaded.blobs,
    carried: carriedSections(loaded),
    openBlob: opened.openBlob,
    loaded,
  }
}

/** A bundle as this site is to be compared with it, its media files named as they are here. */
export const bundleHere = (
  db: Db,
  config: CromboloConfig,
  bundle: ResolvedBundle,
): Promise<ResolvedBundle> => mediaAsHere(db, () => mediaStoreFor(config), bundle)

/** The same, to be staged. */
export const bundleApart = (config: CromboloConfig, bundle: ResolvedBundle) =>
  mediaApart(() => mediaStoreFor(config), bundle)

/**
 * The check an install that never reached the content reports.
 *
 * Nothing was examined, so nothing is outstanding: the refusal is in
 * `problems`, and a caller reading `outstanding.length` must not be told there
 * were content findings when there were none.
 */
const emptyCheck = (bundleId = ''): TransferCheck => ({
  bundleId,
  findings: [],
  outstanding: [],
  plan: [],
  counts: { create: 0, update: 0, unchanged: 0, skip: 0 },
})

function summarise(bundle: ResolvedBundle): BundleSummary {
  const set = bundle.set
  const carried = set.manifest.blobs.filter((blob) => blob.included)
  return {
    id: set.manifest.id,
    from: set.manifest.provenance.siteName || '',
    schemaVersion: set.manifest.provenance.schemaVersion,
    schemaRevision: set.manifest.provenance.schemaRevision,
    snapshot: set.manifest.snapshot,
    nodes: set.nodes.length,
    blobsCarried: carried.length,
    blobBytes: carried.reduce((total, blob) => total + (blob.size ?? 0), 0),
    package: { name: bundle.package.packageName, version: bundle.package.version },
    carriesCode: (set.manifest.carries?.code?.length ?? 0) > 0,
    ...(set.manifest.scope === 'site'
      ? { changes: set.manifest.heldChanges ? set.manifest.heldChanges.length : null }
      : {}),
  }
}

export interface TransferInput extends SectionOptions {
  /** A package directory on this machine, or the name of a bundle the site depends on. */
  bundle: string
  /** The kind of bundle this way in takes (story 306); another is refused, saying which to use. */
  expects?: BundleType
  /** Where the bundle's roots go: a path or a key. */
  under?: string
  /** Decisions by node key, on top of any the bundle carries: `"*"` and per property. */
  resolutions?: Record<string, NodeResolutions>
  resolveAll?: Resolution
  allowMissingBlobs?: boolean
  /** Publish what was live at the source; the check then says which pages would be refused. */
  publish?: boolean
  /** Who asked, recorded on the pending import. */
  by?: string
  /** Whether whoever asked may open an item, so that a refusal may name it (story 937). */
  mayOpen?: (db: Db, key: string) => Promise<boolean>
  /** Opens what the bundle sealed; used for this request only, never stored. */
  passphrase?: string
  /**
   * Install the code the bundle carries here (story 241); left alone unless
   * asked, as story 192 had it. Only where runtime installs are on.
   */
  installCode?: boolean
  /**
   * Install the templates it adds or changes, which are code the server runs
   * (story 336); `installCode` unless said. The Transfer dashboard asks for these
   * alone, for a user given "Install code on this site".
   */
  installTemplates?: boolean
  /** Whether whoever asked may change a user group here; a file that would is refused where not. */
  mayChangeGroups?: boolean
  /** Apply a site bundle older than one this site applied from the same signer (story 316). */
  allowDowngrade?: boolean
  /**
   * Make the site the file's (story 105). `replace` recycles the content and media
   * the file lacks; `replace-all` deletes them. Neither touches people (story 478).
   * Checked as one too, so pages in the recycle bin the file carries come back rather
   * than being refused (story 476).
   */
  replace?: ReplaceMode
  /** The bundle as the caller read it: its files are read again only if they are not the same. */
  read?: ResolvedBundle
  /**
   * Story 837: files under `components/` it deletes, each with what was last sent of it. The
   * import is then staged into a workspace, whatever covers it.
   */
  deleteFiles?: readonly FileToDelete[]
  /**
   * Story 877: into the workspace the stager names, keeping what people changed there since the
   * last import, or nothing is staged. Each import is then whole: what the last one brought and
   * this one doesn't goes back to Main's. Staged whatever covers it.
   */
  keepEdits?: boolean
  /** Story 1120: staged whatever covers it, as every import a command makes is. */
  aside?: boolean
  /**
   * Story 1120: only what no change holds, for a deploy whose change is published: its code, its
   * member types and its workflows.
   */
  unheld?: boolean
  /**
   * Story 695: stages the import whole into a workspace and sends it, when it carries what a
   * workflow covers, deletes files, or Main takes changes only from a workspace. Without it such
   * an import is refused.
   */
  stage?: (staged: ImportToStage) => Promise<ImportStageOutcome>
}

/** Why a bundle's code, migrations or templates are refused where installs are off (story 336). */
export const RUNTIME_INSTALLS_OFF = 'installing code while the site runs is turned off on this site'

/**
 * Who vouches for a bundle's source in place of a signer, given only by code in
 * this process and never from a request (story 319):
 * - `site`: the site's own content files, built here (story 060), which skip the
 *   signer, downgrade and value-migration checks;
 * - `host`: a platform that authenticated the bundle itself, which skips the
 *   signer check only, and is recorded as `signed_by: 'host'`.
 */
export interface Vouch {
  vouchedBy: 'site' | 'host'
}

/**
 * Whether a bundle's signature lets it be applied here: a site bundle only from
 * a signer this site trusts (story 316), an extension by the site's policy
 * (story 060).
 */
async function signatureDecision(
  db: Db,
  config: CromboloConfig,
  bundle: ResolvedBundle,
  provenance: ProvenanceResult,
  input: Pick<TransferInput, 'allowDowngrade'>,
): Promise<SiteBundleTrust> {
  if (provenance.state === 'vouched')
    return vouchedTrust(
      db,
      { name: bundle.package.packageName, version: bundle.package.version },
      { allowDowngrade: input.allowDowngrade },
    )
  if (bundle.set.manifest.bundleType === 'site')
    return siteBundleTrust(db, config, provenance, { allowDowngrade: input.allowDowngrade })
  const problem = provenanceProblem(provenance, config.bundlePolicy)
  return problem ? { problem } : {}
}

/** Where the bundle was built, checked before anything is read further (story 060). */
async function bundleProvenance(bundle: ResolvedBundle, vouch?: Vouch): Promise<ProvenanceResult> {
  if (vouch?.vouchedBy === 'site') return { state: 'local' }
  if (vouch?.vouchedBy === 'host') return { state: 'vouched' }
  return verifyProvenance(bundle.directory)
}

/**
 * The options `check` and `import` share: the bundle's saved decisions, then
 * those given in the backoffice, then the caller's; then placement.
 */
/**
 * Story 494: where another site holds the members, its groups for the check, or that it
 * did not answer: a rule's groups are looked for where the members are.
 */
export async function memberGroupsElsewhere(
  config: CromboloConfig,
  source: MembersSource | undefined = membersSourceFor(config),
): Promise<Pick<CheckOptions, 'memberGroups'>> {
  if (!source) return {}
  try {
    const names = (await source.groups()).map((group) => group.name)
    return { memberGroups: { heldAt: source.source, names } }
  } catch (error) {
    if (!(error instanceof MembersSourceError)) throw error
    return { memberGroups: { heldAt: source.source, unread: error.message } }
  }
}

export async function transferOptions(
  db: Db,
  config: CromboloConfig,
  bundle: ResolvedBundle,
  input: Omit<TransferInput, 'bundle'>,
): Promise<{ options: CheckOptions; under: NodeRow | undefined; problems: string[] }> {
  const saved = loadResolutions(bundle.payloadDir, bundle.set.manifest.id)
  const answers = new TransferAnswerRepository(db)
  const given = await answersInBundle(
    db,
    bundle.set,
    answersByNode(await answers.answers(bundle.set.manifest.id)) as Record<string, NodeResolutions>,
  )
  const pending = await answers.pending(bundle.set.manifest.id)
  const resolutions = mergeResolutions(
    mergeResolutions(saved.file?.byNode ?? {}, given),
    input.resolutions ?? {},
  )
  const resolveAll = input.resolveAll ?? saved.file?.all ?? undefined
  const underRef = input.under ?? saved.file?.under ?? undefined
  let under: NodeRow | undefined
  if (underRef) {
    const resolved = await resolveNodeRef(db, CONTENT_OBJECT_TYPES, underRef)
    if (resolved.ok) under = resolved.node
    else if (resolved.reason === 'not-found')
      under = await inBinAt(db, CONTENT_OBJECT_TYPES, underRef)
    if (!resolved.ok && !under) throw new CommandError(describeRefFailure(underRef, resolved))
  }
  // Whether this environment has a media file is a question only its store can
  // answer; without it `missing-blob` is a finding the check could never raise.
  const store = await mediaStoreFor(config)
  return {
    options: {
      under,
      resolutions,
      resolveAll,
      componentAliases: componentAliasesIn(config.componentsDir, config.siteDir),
      allowMissingBlobs: input.allowMissingBlobs ?? pending?.allowMissingBlobs ?? false,
      hasBlob: async (key: string) => Boolean(await store.get(key)),
      backOfficePath: config.backOfficePath,
      publish: input.publish ?? Boolean(input.replace),
      ...(input.replace ? { replace: true, takeDown: input.publish ?? true } : {}),
      ...typesAfter(config, bundle.carried, input),
      ...(await memberGroupsElsewhere(config)),
    },
    under,
    problems: saved.problems,
  }
}

export interface ContentCheckResult {
  bundle: BundleSummary
  /** Where the payload was read from, which is where saved decisions are written. */
  payloadDir: string
  under: string | null
  check: TransferCheck
  /** What the carried sections would do here; undefined for a content-only bundle. */
  sections: SectionPlan | undefined
  /** The code files installing it would change here; empty when it carries none, or the same. */
  code: SectionFile[]
  /** For a site package (story 306): what it would replace that decides how the site runs. */
  sitePackage?: SitePackageChanges
  /** Where it was built, from its signature (story 060). */
  provenance: ProvenanceResult
  /** Applied, but a person should know why: unsigned or untrusted, outside production (story 316). */
  signatureWarning?: string
  /** Story 1222: for a replace, the site's own member types, user groups and workflows it leaves. */
  left?: LeftHere[]
  /** Story 1372: an extension's user groups, languages and workflows, by name, which no site takes. */
  extensionLeftOut?: string[]
  /** Story 946: the languages the file has and the site lacks, to add before it comes in. */
  missingLanguages?: MissingLanguage[]
  /** Nothing outstanding: the bundle would import cleanly. */
  clean: boolean
  /** Story 490: media files here this bundle would replace, and those it may not. */
  media: { replaced: string[]; refused: string[] }
  /** With `publish`: the pages the import would not publish, and the reason publish gives. */
  publishRefusals: { key: string; reason: string }[]
  /** Story 669: the pages a workflow covers here, left out unless the workflows are skipped. */
  covered: CoveredPage[]
  /** Story 837: what would become of the files it named to be deleted. */
  deletes?: FilesDeleted
  /** Story 877: with `keepEdits`, the workspace it would go into, null where none, and what of it. */
  staging?: KeepingEdits & { into: string | null; notes: string[] }
  /** The decisions this check ran with — the bundle's saved ones under the caller's. */
  decisions: { all: Resolution | null; byNode: Record<string, NodeResolutions> }
  problems: string[]
}

/** What a site package would replace that decides how the site runs: shown before the rest (story 306). */
export interface SitePackageChanges {
  /** `crombolo.config.ts`: created, overwritten, or the same; null when it carries none. */
  config: FileAction | null
  /** `package.json`, which says what the site installs. */
  packageJson: FileAction | null
  /** Dependencies its `package.json` adds, removes or moves to another range. */
  dependencies: { added: string[]; removed: string[]; changed: string[] }
}

const dependenciesOf = (text: string | undefined): Record<string, string> => {
  try {
    const json = JSON.parse(text ?? '{}') as { dependencies?: Record<string, string> }
    return json.dependencies ?? {}
  } catch {
    return {}
  }
}

/** What a site package's code half would change of the site's config and dependencies. */
export function sitePackageChanges(
  config: CromboloConfig,
  carried: CarriedSections,
): SitePackageChanges {
  const plan = planCode(config, carried)
  const action = (file: string) =>
    plan.find((entry) => entry.path === `${BUNDLE_SECTIONS.code}/${file}`)?.action ?? null
  const carriedJson = carried.files.get(`${BUNDLE_SECTIONS.code}/package.json`)
  const sitePackage = join(config.siteDir, 'package.json')
  const incoming = dependenciesOf(carriedJson ? readFileSync(carriedJson, 'utf8') : undefined)
  const current = dependenciesOf(
    existsSync(sitePackage) ? readFileSync(sitePackage, 'utf8') : undefined,
  )
  const names = (record: Record<string, string>) => Object.keys(record).sort()
  return {
    config: action('crombolo.config.ts'),
    packageJson: action('package.json'),
    dependencies: carriedJson
      ? {
          added: names(incoming).filter((name) => !(name in current)),
          removed: names(current).filter((name) => !(name in incoming)),
          changed: names(incoming).filter(
            (name) => name in current && current[name] !== incoming[name],
          ),
        }
      : { added: [], removed: [], changed: [] },
  }
}

/** Story 669: a bundle's pages, as coverage reads them. */
const pagesOfSet = (set: ContentSet) =>
  set.nodes
    .filter((node) => node.kind === 'document')
    .map((node) => ({
      key: node.key,
      name: node.variants[0]?.name ?? node.key,
      parent: node.parent,
      typeAlias: node.contentType.alias,
    }))

/** Story 684: the kind a workflow names that a bundle's item is, for one not a page. */
const NODE_KINDS: Partial<Record<string, WorkflowKind>> = {
  media: 'media',
  element: 'library',
  'element-folder': 'library',
}

/** Story 684: the Main object types of each kind a replace would take away. */
const PRUNED_OF_KIND: Partial<Record<WorkflowKind, string[]>> = {
  media: [ObjectTypes.Media],
  library: [ObjectTypes.Element],
}

/**
 * Story 669: which pages of a bundle a workflow covers here, as an install would find them.
 * Story 684: with its media and Library items, and with `carried`, its files, whose kind a
 * workflow names: answered as `carried` sections without them.
 */
async function coveredOf(
  db: Db,
  set: ContentSet,
  under: NodeRow | undefined,
  replace: ReplaceMode | undefined,
  files?: { config: CromboloConfig; carried: CarriedSections },
): Promise<{
  carried: CoveredPage[]
  kept: CoveredPage[]
  files: CoveredFile[]
  sections: CarriedSections | undefined
}> {
  const pages = await coveredInSet(db, pagesOfSet(set), {
    under: under?.key ?? null,
    pruned: Boolean(replace),
  })
  const all = (await readWorkflows(db)).map((stored) => stored.workflow)
  const naming = (kind: WorkflowKind) => workflowsCovering(all, kind)[0]?.name
  const carried = [...pages.carried]
  const kept = [...pages.kept]
  const inSet = new Set(set.nodes.map((node) => normaliseUuid(node.key)))
  for (const node of set.nodes) {
    const kind = NODE_KINDS[node.kind]
    const workflow = kind && naming(kind)
    if (workflow)
      carried.push({ key: node.key, name: node.variants[0]?.name ?? node.key, workflow })
  }
  if (replace)
    for (const [kind, types] of Object.entries(PRUNED_OF_KIND) as [WorkflowKind, string[]][]) {
      const workflow = naming(kind)
      if (!workflow) continue
      const rows = await db.q
        .selectFrom('node')
        .select(['unique_id', 'text'])
        .where('node_object_type', 'in', types)
        .where('trashed', '=', db.dialect.boolValue(false) as boolean)
        .execute()
      for (const row of rows) {
        const key = normaliseUuid(String(row.unique_id))
        if (!inSet.has(key)) kept.push({ key, name: row.text ? String(row.text) : key, workflow })
      }
    }
  if (!files || all.length === 0) return { carried, kept, files: [], sections: files?.carried }
  const coveredBy = (key: string) => {
    if (isWorkflowKey(key)) return undefined
    const kind = workflowKindOfFile(key)
    return kind ? naming(kind) : undefined
  }
  const left = keepCoveredFiles(files.config, files.carried, coveredBy, Boolean(replace))
  return { carried, kept, files: left.left, sections: left.carried }
}

/**
 * Story 695: what a workflow covers of a bundle here, for a writer of bundles other than
 * `installBundleContent` (`crombolo start --bundle`). Nothing replaced.
 */
export async function coveredInBundle(
  db: Db,
  set: ContentSet,
  under: NodeRow | undefined,
): Promise<CoveredPage[]> {
  const found = await coveredOf(db, set, under, undefined)
  return [...found.carried, ...found.kept]
}

/** Story 979: the answers an import is staged with. */
export const answersGiven = ({ resolutions, resolveAll }: CheckOptions): AnswersGiven => ({
  resolutions,
  resolveAll,
})

/** Story 669: covered pages written to Main without approval, on the record. */
export async function recordWorkflowsSkipped(
  db: Db,
  bundle: string,
  pages: readonly CoveredPage[],
  by: string,
  run: string,
): Promise<void> {
  if (pages.length === 0) return
  await recordAudit(db, {
    category: 'content',
    action: 'Workflows skipped',
    entityType: 'Bundle',
    entityName: bundle,
    detail: `written to Main without approval, run ${run}: ${pages.map((page) => `"${page.name}" (${page.workflow})`).join(', ')}`,
    source: 'request',
    userKey: null,
    userName: by,
    ipAddress: null,
    forwardedFor: null,
  }).catch(() => {})
}

/** Story 980: a bundle checked as it is staged, by the comparison an import straight to Main makes. */
async function stagedCheck(
  db: Db,
  set: ContentSet,
  options: CheckOptions,
  publish: boolean | undefined,
  carried: CarriedSections,
  /** Answered as an import that publishes itself is: what would keep it waiting stops it. */
  deploys = false,
): Promise<{ check: TransferCheck; held: string[] }> {
  const check = await checkBundle(db, set, { ...options, publish: publish ?? false, staged: true })
  const findings = check.findings.map((finding) => {
    if (holdsAnImport(finding.code) && !deploys) return { ...finding, kind: 'auto' as const }
    return finding.code === 'language-missing' && finding.subjectType === 'bundle'
      ? { ...finding, message: languagesFirst([finding.subjectName ?? '']) }
      : finding
  })
  return {
    check: { ...check, findings, outstanding: findings.filter((f) => f.kind !== 'auto') },
    held: heldFor(check.findings, { types: carriesTypeFiles(carried) }),
  }
}

const carriesTypeFiles = ({ carries }: CarriedSections): boolean =>
  Boolean(carries.schema?.length || carries.components?.length)

/** What nothing is staged for until it is answered; staging itself refuses the rest. */
const stopsStaging = (check: TransferCheck) =>
  check.outstanding.filter((f) => f.code === 'local-edit' || f.code === 'move-refused')

/** What its check says of a staged import, for its answer and its workspace. */
function saidOfStaged(
  check: TransferCheck,
  carried: CarriedSections,
): NonNullable<ImportToStage['says']> {
  // Checked against the types here, which the bundle's own may be to change.
  const types = carriesTypeFiles(carried)
  return check.findings.flatMap((f) => {
    const named =
      f.code === 'local-kept' ||
      f.code === REPLACED_HERE ||
      (holdsAnImport(f.code) && f.code !== 'local-trashed' && f.code !== 'invalid-blocks') ||
      (!types && ['invalid-blocks', 'editor-mismatch', 'language-missing'].includes(f.code))
    if (!named || !f.subjectKey) return []
    return [
      {
        key: f.subjectKey,
        name: f.subjectName ?? f.subjectKey,
        says: f.message,
        ...(f.code === 'local-kept' ? {} : { replaced: true as const }),
      },
    ]
  })
}

const DELETES_NEED_WORKSPACE = 'Files are deleted only by an import into a workspace.'
const EDITS_NEED_WORKSPACE = 'Edits are kept only by an import into a workspace.'

/** Read-only: what installing a bundle here would do. Its findings go to the Upgrades and imports dashboard. */
export async function checkBundleContent(
  db: Db,
  site: CromboloConfig,
  input: TransferInput & { skipWorkflows?: boolean; deploys?: boolean },
  vouch?: Vouch,
): Promise<ContentCheckResult> {
  const config = await importingConfig(db, site)
  const read = await bundleHere(
    db,
    config,
    readBundle(input.bundle, config.siteDir, input.passphrase, {
      expects: input.expects,
      before: input.read,
    }),
  )
  const provenance = await bundleProvenance(read, vouch)
  const signature = await signatureDecision(db, config, read, provenance, input)
  if (signature.problem) throw new CommandError(`This bundle is refused: ${signature.problem}.`)
  const prepared = await transferOptions(db, config, read, input)
  const inBin = prepared.under?.trashed === true
  const {
    carried: whole,
    left,
    needed,
  } = input.replace
    ? await replacingWith(db, config, read.carried)
    : { carried: read.carried, left: [], needed: [] }
  const lacked = input.withoutFiles || input.withoutSchema ? [] : neededSaid(needed, false)
  const found = await coveredOf(db, read.set, prepared.under, input.replace, {
    config,
    carried: whole,
  })
  const covered = [...found.carried, ...found.kept, ...found.files]
  const workspaceOnly = !writtenToMain(input)
  const stages =
    (covered.length > 0 && !input.skipWorkflows) ||
    workspaceOnly ||
    Boolean(input.deleteFiles?.length || input.keepEdits)
  const bundle = stages ? await bundleApart(config, read) : read
  const { check } = stages
    ? await stagedCheck(
        db,
        bundle.set,
        prepared.options,
        prepared.options.publish,
        whole,
        // One a workflow covers waits for its approval whatever it lacks.
        input.deploys === true && covered.length === 0,
      )
    : { check: await checkBundle(db, bundle.set, prepared.options) }
  let deletes: FilesDeleted | undefined
  let staging: ContentCheckResult['staging']
  if (input.deleteFiles?.length || input.keepEdits) {
    if (!input.stage || (input.keepEdits && input.skipWorkflows))
      throw new ImportStagingRefused(
        input.keepEdits ? EDITS_NEED_WORKSPACE : DELETES_NEED_WORKSPACE,
        400,
      )
    const would =
      inBin || stopsStaging(check).length > 0
        ? undefined
        : await input.stage({
            payloadDir: bundle.payloadDir,
            opened: { set: bundle.set, openBlob: bundle.openBlob, loaded: bundle.loaded },
            name: bundle.package.packageName ?? bundle.set.manifest.id,
            bundleId: bundle.set.manifest.id,
            replace: Boolean(input.replace),
            publish: input.publish ?? Boolean(input.replace),
            under: prepared.under?.key ?? null,
            answers: answersGiven(prepared.options),
            plan: check.plan,
            says: saidOfStaged(check, whole),
            deleteFiles: input.deleteFiles,
            ...(input.keepEdits ? { keepEdits: true } : {}),
            check: true,
          })
    if (would) {
      deletes = would.deletes
      if (would.edits && !would.workspace)
        staging = { ...would.edits, into: would.into ?? null, notes: would.notes ?? [] }
    }
  }
  const set = bundle.set
  const carried = whole
  await recordPending(db, bundle, input, prepared.options.allowMissingBlobs ?? false)
  // Rehearsed rather than predicted, so the refusals are publish's own, word
  // for word; only once nothing is outstanding, since the import stops there.
  const refusals =
    input.publish && check.outstanding.length === 0
      ? ((await rehearsePublish(db, set, prepared.options)) ?? [])
      : []
  const names = new Map(set.nodes.map((node) => [node.key, node.variants[0]?.name ?? node.key]))
  for (const refusal of refusals)
    check.findings.push({
      kind: 'auto',
      code: 'publish-refused',
      subjectType: 'document',
      subjectKey: refusal.key,
      subjectName: names.get(refusal.key) ?? refusal.key,
      propertyAlias: null,
      culture: null,
      message: `"${names.get(refusal.key) ?? refusal.key}" would not be published: ${refusal.reason}`,
      link: null,
    })
  // Story 669: on the Upgrades and imports dashboard, beside the check's own; not the check's.
  const subjectOf = (key: string): Finding['subjectType'] => {
    const node = bundle.set.nodes.find((n) => normaliseUuid(n.key) === normaliseUuid(key))
    return !node
      ? 'file'
      : node.kind === 'media'
        ? 'media'
        : node.kind === 'document'
          ? 'document'
          : 'element'
  }
  const coveredFindings: typeof check.findings = covered.map((page) => ({
    kind: 'auto',
    code: WORKFLOW_COVERS,
    subjectType: subjectOf(page.key),
    subjectKey: page.key,
    subjectName: page.name,
    propertyAlias: null,
    culture: null,
    message: page.workflow,
    link: null,
  }))
  // Under this bundle's own scope, so two bundles in flight do not resolve each other's.
  await writeReport(db, [...check.findings, ...coveredFindings], {
    source: 'transfer',
    scope: set.manifest.id,
  })
  const media =
    bundle.blobs.size > 0
      ? await planMedia(db, await mediaStoreFor(config), bundle)
      : { fresh: [], replaced: [], refused: [] }
  const lacking = missingLanguages(
    bundle.set.manifest.dependencies.schema.languages,
    (await new LanguageRepository(db).all()).map(({ isoCode }) => isoCode),
    bundle.carried.files.get('schema/languages.ts'),
  )
  return {
    bundle: summarise(bundle),
    payloadDir: bundle.payloadDir,
    under: prepared.under && !inBin ? (prepared.under.text ?? prepared.under.key) : null,
    check: await checkFor(db, check, prepared.under, input),
    sections: carriesSections(carried) ? await planSections(db, config, carried, input) : undefined,
    code: codeChanges(planCode(config, bundle.carried)),
    ...(bundle.set.manifest.bundleType === 'site'
      ? { sitePackage: sitePackageChanges(config, bundle.carried) }
      : {}),
    provenance,
    ...(signature.warning ? { signatureWarning: signature.warning } : {}),
    ...(left.length > 0 ? { left } : {}),
    ...leftOutOf(bundle),
    ...(lacking.length > 0 ? { missingLanguages: lacking } : {}),
    clean: check.outstanding.length === 0 && media.refused.length === 0 && lacked.length === 0,
    media: { replaced: media.replaced, refused: media.refused },
    publishRefusals: refusals,
    covered,
    ...(deletes ? { deletes } : {}),
    ...(staging ? { staging } : {}),
    decisions: {
      all: prepared.options.resolveAll ?? null,
      byNode: { ...(prepared.options.resolutions ?? {}) },
    },
    problems: [
      ...prepared.problems,
      ...lacked,
      ...(media.refused.length > 0 ? mediaRefusal(media.refused) : []),
    ],
  }
}

/** A check as whoever asked may read it: a place in the recycle bin named if they may open it. */
async function checkFor(
  db: Db,
  check: TransferCheck,
  under: NodeRow | undefined,
  input: Pick<TransferInput, 'mayOpen'>,
): Promise<TransferCheck> {
  if (!under?.trashed || !(await input.mayOpen?.(db, under.key))) return check
  return placeNamed(check, under.text ?? under.key)
}

/** Story 669: a check's finding naming a page a workflow covers, its message the workflow. */
export const WORKFLOW_COVERS = 'workflow-covers'

/** Story 490: why media files here stop an install. */
const mediaRefusal = (keys: readonly string[]) => [
  `${keys.length} media file(s) here belong to another item, and this bundle would replace them`,
  ...keys,
]

export interface ContentImportInput extends TransferInput {
  /**
   * Story 669: write what a workflow covers to Main, without approval: an administrator's
   * choice, made each time and audited. Story 695: never past Main merge-only.
   */
  skipWorkflows?: boolean
  /** Story 695: a site's first content, written whole: nothing is in Main for a workflow to keep. */
  firstContent?: boolean
  publish?: boolean
  label?: string
  /** Postgres: the caller has taken a backup itself. */
  backupTaken?: boolean
}

export interface ContentImportResult {
  bundle: BundleSummary
  backup: BackupResult
  /**
   * What the carried sections did, when the bundle carried any.
   *
   * Applied before the content and outside the content run's ledger entry: the
   * files are now in `schema/` and the views directory, where the repository
   * owns them — so a revert takes the content back and git takes the files.
   */
  sections: SectionResult | undefined
  /** Where the originals of any replaced files were kept, for a revert. */
  replacedFilesKept?: string | undefined
  /** Story 490: the media files replaced, kept in the run's folder for a revert. */
  mediaReplaced?: string[]
  /** Undefined when the import was refused; then nothing was written. */
  runId: string | undefined
  check: TransferCheck
  blobs: { placed: number; bytes: number } | null
  published: number
  publishFailures: { key: string; reason: string }[]
  /** Story 1122: the times its pages had in the file, which are left out. */
  timesLeft?: string[]
  problems: string[]
  /**
   * Story 695: staged into a workspace and sent for approval rather than written; null when
   * staging it would change nothing. Absent when it was written, or refused.
   */
  staged?: StagedImport | null
  /** Story 978: what is left as it is here, where staging it changed nothing. */
  notes?: string[]
  /**
   * What it carries that no change holds, where staging it changed nothing; of one written to
   * Main, the code it left as it is here.
   */
  notStaged?: string[]
  /** Story 1222: the site's member types, user groups and workflows that the file has otherwise, left as they are. */
  left?: LeftHere[]
  /** Story 1372: an extension's user groups, languages and workflows, by name, which no site takes. */
  extensionLeftOut?: string[]
  /** Story 695: what a workflow covers in it, as the check names it. */
  covered?: CoveredPage[]
  /** Story 837: what became of the files it named to be deleted. */
  deletes?: FilesDeleted
  /** Story 877: with `keepEdits`, whether it updated, replaced or opened its workspace, and what was kept. */
  edits?: KeepingEdits
  /** Story 669: the covered pages written to Main without approval, as asked. */
  withoutApproval?: CoveredPage[]
  /** What the file's site data did here, when it carried any (story 189). */
  siteData?: SiteDataApplied
  /** The code it installed, when asked to and it changed any: live after a restart. */
  code?: CodeInstall
  /** Where it was built, from its signature (story 060); absent when refused before it was read. */
  provenance?: ProvenanceResult
  /** Applied, but a person should know why: unsigned or untrusted, outside production (story 316). */
  signatureWarning?: string
  /**
   * The schema state current before the import and after it: where they differ, nodes
   * running before it are behind the database and drain until they restart.
   */
  schema?: { before: number | null; after: number | null }
}

/**
 * What the dashboard needs to run this bundle's import again: where it was
 * found and what it was asked to do. A directory is this server's path.
 */
async function recordPending(
  db: Db,
  bundle: ResolvedBundle,
  input: TransferInput,
  allowMissingBlobs: boolean,
): Promise<void> {
  const manifest = bundle.set.manifest
  await new TransferAnswerRepository(db).recordCheck({
    bundleId: manifest.id,
    label: manifest.label ?? (bundle.package.name || bundle.package.packageName),
    target: bundle.dependency ? bundle.package.packageName : bundle.directory,
    targetKind: bundle.dependency ? 'package' : 'directory',
    under: input.under ?? null,
    publish: input.publish ?? false,
    allowMissingBlobs,
    checkedAt: new Date(),
    checkedBy: input.by ?? null,
  })
}

/**
 * The decisions an import of this bundle would run with — saved, then given
 * in the backoffice — as the `resolutions.json` the CLI's `--save` writes.
 */
export async function pendingResolutionsFile(
  db: Db,
  config: CromboloConfig,
  bundleId: string,
): Promise<string | undefined> {
  const pending = await new TransferAnswerRepository(db).pending(bundleId)
  if (!pending) return undefined
  const bundle = readBundle(pending.target, config.siteDir)
  const saved = loadResolutions(bundle.payloadDir, bundleId)
  const given = answersByNode(await new TransferAnswerRepository(db).answers(bundleId))
  return writeResolutions({
    bundleId,
    under: pending.under ?? saved.file?.under ?? null,
    all: saved.file?.all ?? null,
    byNode: mergeResolutions(saved.file?.byNode ?? {}, given as Record<string, NodeResolutions>),
  })
}

/** Thrown inside the import's transaction to roll everything back, carrying why. */
type Overtaken = (tx: Db) => Promise<boolean>

/** Thrown where a definition was changed after the import last copied it. */
class DefinitionsMoving extends Error {}
const SETTLE_TRIES = 5
const STILL_MOVING =
  'Nothing was imported: the site’s files are being changed right now. Try again in a moment.'

/**
 * Story 1284: puts an import's content in with its copies as the site's own definitions are now, and
 * again where they change meanwhile. The caller holds `Schema`.
 */
async function onSettled<T>(
  db: Db,
  config: CromboloConfig,
  staged: StagedSections,
  replace: boolean,
  put: (overtaken: Overtaken) => Promise<T>,
): Promise<T> {
  for (let tries = SETTLE_TRIES; ; tries--) {
    await definitionsWritten(db, config)
    const overtaken = definitionsOvertaken(config)
    noteSettled(staged.dir, settleDefinitions(config, staged, replace))
    await reached('import:settled')
    try {
      return await put(overtaken)
    } catch (error) {
      if (!(error instanceof DefinitionsMoving)) throw error
      if (tries <= 1) throw new InstallRefused([STILL_MOVING])
    }
    await Bun.sleep(50)
  }
}

class InstallRefused extends Error {
  constructor(
    readonly problems: string[],
    readonly result?: ImportResult,
  ) {
    super(problems[0] ?? 'the import was refused')
  }
}

/**
 * Back up, re-check, then apply all or nothing and record the run (story 105).
 *
 * Three phases. **Stage**: every carried section is written into a copy under
 * the run's directory, and the media files are placed under their own keys.
 * **One transaction**: the prune a replace asks for, the schema sync against
 * the staged copy, the dictionary and the content — so a refusal anywhere
 * leaves the database as it was. **Swap**: once it commits, the staged folders
 * move into place and what they replace is kept for the run's revert. A
 * failure before the swap leaves the site's files untouched and removes the
 * media files it placed.
 */
export async function installBundleContent(
  db: Db,
  config: CromboloConfig,
  input: ContentImportInput,
  vouch?: Vouch,
): Promise<ContentImportResult> {
  const state = async () => (await currentSchemaState(db).catch(() => undefined))?.id ?? null
  const before = await state()
  const result = await installBundleContentAs(db, config, input, vouch).catch((error: unknown) => {
    if (!(error instanceof BlobChangedError)) throw error
    throw new CommandError('The bundle is incomplete or damaged; nothing was read from it.', [
      error.message,
    ])
  })
  // Story 1121: a file of an earlier release can hold a draft beside what is live.
  if (input.firstContent && result.runId) await settleMain(db, { config })
  return { ...result, schema: { before, after: await state() } }
}

/** What is left out of an extension, by name, for what a check and an import answer. */
const leftOutOf = ({ loaded }: ResolvedBundle): { extensionLeftOut?: string[] } => {
  const names = extensionLeftOut(loaded)
  return names.length > 0 ? { extensionLeftOut: names } : {}
}

/** Whether a change holds a file a bundle carries, by its path there. */
export function heldByChange(path: string): boolean {
  if (path === SITE_DICTIONARY) return true
  const key = siteFileKey(path)
  const problem = key ? changeFileProblem(key) : undefined
  return key !== undefined && problem !== MEMBER_TYPE_PLACE && problem !== WORKFLOW_PLACE
}

/** What a deploy writes beside its change: nothing of the code a host delivers (story 1220). */
const besideChange = (path: string, { codeFromHost }: Pick<CromboloConfig, 'codeFromHost'>) =>
  !heldByChange(path) && !(codeFromHost && path.startsWith(`${BUNDLE_SECTIONS.code}/`))

/** Whether a bundle has something no change holds, so a deploy writes it once its change is published. */
export const carriesUnheld = (carried: CarriedSections, config: CromboloConfig): boolean =>
  Object.values(carried.carries).some((paths) => paths.some((path) => besideChange(path, config)))

/** What of a bundle no change holds. */
function unheldOf(bundle: ResolvedBundle, config: CromboloConfig): ResolvedBundle {
  const carries = Object.fromEntries(
    Object.entries(bundle.carried.carries).flatMap(([section, paths]) => {
      const left = paths.filter((path) => besideChange(path, config))
      return left.length > 0 ? [[section, left]] : []
    }),
  )
  const files = new Map([...bundle.carried.files].filter(([path]) => besideChange(path, config)))
  return {
    ...bundle,
    blobs: new Map(),
    carried: { ...bundle.carried, carries, files },
    set: { ...bundle.set, nodes: [] },
  }
}

async function installBundleContentAs(
  db: Db,
  site: CromboloConfig,
  asked: ContentImportInput,
  vouch?: Vouch,
): Promise<ContentImportResult> {
  // A new site's first content brings its code with it.
  const config = asked.firstContent ? site : await importingConfig(db, site)
  const input = asked.unheld ? { ...asked, allowMissingBlobs: true } : asked
  const read = await bundleHere(
    db,
    config,
    readBundle(input.bundle, config.siteDir, input.passphrase, {
      expects: input.expects,
      before: input.read,
    }),
  )
  const bundle = input.unheld ? unheldOf(read, config) : read
  const { blobs } = bundle
  let carried = bundle.carried
  const set = bundle.set
  // Before the backup and the sections: nothing of a bundle that cannot be
  // opened is applied.
  if (set.sealed)
    throw new PassphraseError(
      'This bundle is encrypted: give the passphrase it was exported with. Nothing was written.',
    )
  const manifest = set.manifest
  const replace = input.replace
  const refuse = (problems: string[], backup?: BackupResult): ContentImportResult => ({
    bundle: summarise(bundle),
    backup: backup ?? { kind: 'none' },
    runId: undefined,
    check: emptyCheck(manifest.id),
    blobs: null,
    published: 0,
    publishFailures: [],
    problems,
    sections: undefined,
    ...leftOutOf(bundle),
  })

  // What has to be true before anything is backed up or written.
  if (input.mayChangeGroups === false && groupChanges(config, carried).length > 0)
    return refuse([GROUPS_NEED_ADMINISTRATOR.detail])
  const provenance = await bundleProvenance(bundle, vouch)
  const signature = await signatureDecision(db, config, bundle, provenance, input)
  if (signature.problem)
    return { ...refuse([`this bundle is refused: ${signature.problem}`]), provenance }
  if (replace && manifest.scope !== 'site')
    return refuse(['only a whole-site file (crombolo site export) can replace a site'])
  const missing = requiresProblems(manifest, config.siteDir)
  if (missing.length > 0) return refuse(missing)
  const next = { bundle: manifest.id, replace: Boolean(replace), brings: bringsOf(input) }
  // One that may yet be staged puts nothing in itself.
  const straight = input.firstContent || (input.skipWorkflows && writtenToMain(input))
  if (carriesSections(carried))
    await db.locks.withLock(Locks.Schema, () =>
      wholeFolders(db, config, straight ? next : undefined),
    )
  let left: LeftHere[] = []
  if (replace) {
    const taken = await replacingWith(db, config, carried, input.firstContent === true)
    if (taken.needed.length > 0 && !input.withoutFiles && !input.withoutSchema)
      return refuse(neededSaid(taken.needed, true))
    ;({ carried, left } = taken)
  }
  // Story 459: an extension's root and the keys it ships, before anything is written.
  const extension = bundle.package.bundleType === 'extension' ? bundle.package : undefined
  const shippedPages = set.nodes
    .filter((node) => node.kind === 'document')
    .map((node) => ({ key: node.key, name: node.variants[0]?.name ?? node.key }))
  if (extension) {
    const problem = await extensionInstallProblem(db, config, extension, shippedPages)
    if (problem) return { ...refuse([problem]), provenance }
  }
  // Its own pages and types, from an earlier install: an upgrade replaces them.
  const owned = extension ? await new ExtensionItemRepository(db).of(extension.id) : []
  const ownPages = new Set(owned.filter((item) => item.kind === 'page').map((item) => item.key))
  const takeBundle = new Set(
    set.nodes.filter((node) => ownPages.has(normaliseUuid(node.key))).map((node) => node.key),
  )
  const ownTypeFiles = typePathsOf(
    carried,
    new Set(
      owned.filter((item) => EXTENSION_TYPE_KINDS.includes(item.kind)).map((item) => item.key),
    ),
  )
  if (manifest.media === 'omitted' && !input.allowMissingBlobs)
    return refuse([
      'this file was written without its media files (--no-media); pass --allow-missing-media to import the media items without them',
    ])
  // Referenced media arrives in the store one file at a time, before the file
  // that names it (story 107): every one has to be there already.
  let referencedPresent = false
  if (manifest.media === 'referenced') {
    const store = await mediaStoreFor(config)
    const absent: string[] = []
    for (const blob of manifest.blobs) if (!(await store.get(blob.key))) absent.push(blob.key)
    if (absent.length > 0 && !input.allowMissingBlobs)
      return refuse([
        `${absent.length} media file(s) this file refers to are not in the media store yet`,
        ...absent,
      ])
    referencedPresent = true
  }

  // A replace takes the file's side of every difference, and replaces files.
  const replaced: ContentImportInput = replace
    ? { ...input, resolveAll: 'take-bundle', replaceFiles: true, publish: input.publish ?? true }
    : input
  const effective: ContentImportInput = referencedPresent
    ? { ...replaced, allowMissingBlobs: true }
    : replaced

  const prepared = await transferOptions(db, config, bundle, effective)
  const outstanding = async (check: TransferCheck, backup?: BackupResult) => {
    await writeReport(db, check.findings, { source: 'transfer', scope: manifest.id })
    await recordPending(db, bundle, input, prepared.options.allowMissingBlobs ?? false)
    return {
      ...refuse(prepared.problems, backup),
      check: await checkFor(db, check, prepared.under, input),
    }
  }
  // Story 937: before it is staged, backed up or written.
  if (prepared.under?.trashed) {
    const findings = [placeInBin(manifest.id)]
    const check = { ...emptyCheck(manifest.id), findings, outstanding: findings }
    return { ...(await outstanding(check)), provenance }
  }
  // Story 979: an answer that names nothing holds the import back, staged or not.
  const inVain = await answersInVain(db, set, prepared.options.resolutions ?? {})
  if (inVain.length > 0)
    return {
      ...(await outstanding({ ...emptyCheck(manifest.id), findings: inVain, outstanding: inVain })),
      provenance,
    }
  // What isn't written to Main (story 1119), and what a workflow covers, is staged whole into a
  // workspace and sent for approval.
  const covered = await coveredOf(db, set, prepared.under, replace, { config, carried })
  const coveredAll = [...covered.carried, ...covered.kept, ...covered.files]
  const workspaceOnly = !writtenToMain(input)
  const skipping = input.firstContent === true || (input.skipWorkflows === true && !workspaceOnly)
  const deleteFiles = input.deleteFiles ?? []
  if (deleteFiles.length > 0 && (skipping || input.skipWorkflows))
    throw new ImportStagingRefused(DELETES_NEED_WORKSPACE, 400)
  const keepEdits = input.keepEdits === true
  if (keepEdits && (skipping || input.skipWorkflows))
    throw new ImportStagingRefused(EDITS_NEED_WORKSPACE, 400)
  if (
    !skipping &&
    (coveredAll.length > 0 || workspaceOnly || deleteFiles.length > 0 || keepEdits)
  ) {
    if (!input.stage)
      return {
        ...refuse([
          deleteFiles.length > 0
            ? DELETES_NEED_WORKSPACE
            : keepEdits
              ? EDITS_NEED_WORKSPACE
              : workspaceOnly
                ? MAIN_MERGE_ONLY_WORDS
                : `a workflow covers what this import brings: ${coveredAll.map((page) => `"${page.name}" (${page.workflow})`).join(', ')}`,
        ]),
        covered: coveredAll,
        provenance,
      }
    const apart = await bundleApart(config, bundle)
    const { check, held } = await stagedCheck(
      db,
      apart.set,
      { ...prepared.options, takeBundle },
      effective.publish,
      carried,
    )
    if (stopsStaging(check).length > 0)
      return { ...(await outstanding(check)), covered: coveredAll, provenance }
    const label = input.label ?? bundle.package.packageName ?? manifest.id
    const staged = await input.stage({
      payloadDir: bundle.payloadDir,
      opened: { set: apart.set, openBlob: apart.openBlob, loaded: apart.loaded },
      name: label,
      bundleId: manifest.id,
      replace: Boolean(replace),
      publish: effective.publish ?? false,
      under: prepared.under?.key ?? null,
      answers: answersGiven(prepared.options),
      plan: check.plan,
      says: saidOfStaged(check, carried),
      ...(held.length > 0 ? { held } : {}),
      ...(deleteFiles.length > 0 ? { deleteFiles } : {}),
      ...(keepEdits ? { keepEdits } : {}),
    })
    await writeReport(db, check.findings, { source: 'transfer', scope: manifest.id })
    await new TransferAnswerRepository(db).clear(manifest.id)
    const change = !staged?.workspace ? await importHadNothing(db, manifest.id, label) : undefined
    return {
      ...refuse([]),
      ...(change ? { runId: change } : {}),
      check,
      staged: staged?.workspace ? staged : null,
      ...(staged && !staged.workspace && staged.notes ? { notes: staged.notes } : {}),
      ...(staged && !staged.workspace && staged.notStaged ? { notStaged: staged.notStaged } : {}),
      ...(staged?.deletes ? { deletes: staged.deletes } : {}),
      ...(staged?.edits ? { edits: staged.edits } : {}),
      ...(left.length > 0 ? { left } : {}),
      covered: coveredAll,
      provenance,
    }
  }

  // The coarse layer, under the fine-grained revert: in-place conversion is not
  // reversible by itself, so the same rule as `upgrade` applies here.
  const backup = await backupBefore(config, {
    reason: 'content-import',
    backupTaken: input.backupTaken,
  })
  const started = performance.now()

  /**
   * Structure first, but planned before anything is written: a blocking
   * schema change is caught from an overlay copy, and a file an editor may
   * have changed is not replaced without being asked.
   */
  const plan = carriesSections(carried)
    ? await planSections(db, config, carried, effective)
    : undefined
  if (plan?.schema?.classification === 'breaking')
    return refuse(
      [
        'the schema this bundle carries cannot be applied here without data work',
        ...plan.schema.findings,
      ],
      backup,
    )
  // The code half (story 241): only when asked, only where installs happen here.
  const code = effective.installCode ? codeChanges(planCode(config, carried)) : []
  const installing = new Set(code.map((file) => file.path))
  const leftOut = codeChanges(codeHere(config, carried)).flatMap(({ path }) =>
    installing.has(path) ? [] : [path],
  )
  if (code.length > 0 && !config.runtimeInstalls) return refuse([RUNTIME_INSTALLS_OFF], backup)
  // A bundle's value migrations are code too (story 300), unless they are the site's own.
  const migrations =
    vouch?.vouchedBy === 'site' || effective.withoutSchema ? [] : migrationChanges(config, carried)
  if (migrations.length > 0 && (!effective.installCode || !config.runtimeInstalls))
    return refuse(
      [
        effective.installCode
          ? RUNTIME_INSTALLS_OFF
          : 'this bundle brings schema migrations, which are code: install its code to bring them',
        ...migrations.map((file) => file.path),
      ],
      backup,
    )
  // A host that puts a site in the place of another brings its templates, whatever installs here.
  const takesTemplates =
    (effective.installTemplates ?? effective.installCode) === true &&
    (config.runtimeInstalls || (Boolean(replace) && vouch?.vouchedBy === 'host'))
  // Templates are code as well (story 336): the server imports and runs them.
  const templates =
    vouch?.vouchedBy === 'site' || effective.withoutFiles ? [] : componentChanges(config, carried)
  if (templates.length > 0 && !takesTemplates)
    return refuse(
      [
        config.runtimeInstalls
          ? 'this bundle adds or changes templates, which are code: installing them needs the permission to install code on this site'
          : RUNTIME_INSTALLS_OFF,
        ...templates.map((file) => file.path),
      ],
      backup,
    )
  // So is a stylesheet that loads a module, and the module it loads (story 483).
  const loaded =
    vouch?.vouchedBy === 'site' || effective.withoutFiles
      ? []
      : stylesheetCodeChanges(config, carried)
  if (loaded.length > 0 && !takesTemplates)
    return refuse(
      [
        config.runtimeInstalls
          ? 'this bundle adds or changes a stylesheet that loads a module, or the module one loads, which is code: installing it needs the permission to install code on this site'
          : RUNTIME_INSTALLS_OFF,
        ...loaded.map((file) => file.path),
      ],
      backup,
    )
  const needingPermission = [
    ...(plan ? replacementsNeedingPermission(plan, effective) : []).filter(
      (file) => !ownTypeFiles.has(file.path),
    ),
    ...(effective.replaceFiles ? [] : code.filter((file) => file.action === 'overwrite')),
  ]
  if (needingPermission.length > 0)
    return refuse(
      [
        `${needingPermission.length} file(s) here would be replaced; pass --replace-files to allow it`,
        ...needingPermission.map((file: SectionFile) => file.path),
      ],
      backup,
    )

  // Story 1066: over files older than Main's types it would put those back.
  const held = plan || replace ? await heldBeside(db, config, covering(next)) : undefined
  if (held) return refuse([held], backup)

  const changedFiles = changedFileSections(config, carried, plan, {
    ...effective,
    replace: Boolean(replace),
  })

  // Story 490: a file here that is another item's is never replaced, and none is written first.
  const store = blobs.size > 0 ? await mediaStoreFor(config) : undefined
  const media = store ? await planMedia(db, store, bundle) : undefined
  if (media && media.refused.length > 0) return refuse(mediaRefusal(media.refused), backup)

  // Story 493: what changed on disk before this is a change of its own, not this run's.
  const siteFiles = await siteFileSourceFor(db, config)
  await reconcileSiteFiles(db, siteFiles, { by: config.nodeId, whole: true })

  // ---- 1. Stage
  const runDir = stageBackups(config)
  const staged =
    plan || replace
      ? stageSections(config, carried, { ...effective, replace: Boolean(replace) }, runDir)
      : undefined
  let placed: ContentImportResult['blobs'] = null
  const toFinish = (imported: ImportResult | undefined): ImportToFinish => ({
    run: imported?.runId ?? '',
    dir: basename(runDir),
    at: '',
  })
  const undoStage = async () => {
    for (const key of media?.fresh ?? []) await store?.delete(key).catch(() => {})
    if (store) await restoreMedia(store, runDir).catch(() => {})
    rmSync(runDir, { recursive: true, force: true })
  }
  const label = `${bundle.package.packageName}@${bundle.package.version}`
  try {
    if (store && media) {
      await keepMedia(store, runDir, media.replaced)
      notePut(runDir, media.put)
    }
    // Story 952: from here on a server that stops leaves it to the next to start.
    planImport(
      config,
      runDir,
      {
        label,
        sections: Object.keys(staged?.next ?? {}) as BundleSection[],
        changed: changedFiles,
        code: stageCode(carried, code, runDir),
        domains: Boolean(replace),
        placed: media?.fresh ?? [],
        ...(staged ? { copied: staged.copied, replace: Boolean(replace) } : {}),
        ...(config.schemaStore ? { schemaDir: config.schemaDir } : {}),
      },
      set.siteData,
    )
    if (store && media) placed = await placeBlobs(store, blobs, bundle.openBlob)
    await reached('import:staged')
  } catch (error) {
    await undoStage()
    throw error
  }

  const carriesSchema = (carried.carries.schema ?? []).length > 0
  // Story 509: page, block and composition types are files under components/; story 689:
  // workflows too, synced into Main's store so their `onChange` reaches what waits.
  const carriesTypes = (carried.carries.components ?? []).some(
    (path) => path.endsWith('.type.ts') || isWorkflowKey(path),
  )
  // ---- 2. One transaction
  let schemaAction: string | undefined
  let dictionary: SectionResult['dictionary']
  let result: ImportResult | undefined
  let made: ImportResult | undefined
  let swapped: Awaited<ReturnType<typeof swapImport>>
  // Story 669: covered pages written to Main without approval, on the record each time.
  const withoutApproval = skipping && input.firstContent !== true ? coveredAll : []
  try {
    const taken =
      staged && (staged.next.schema || (staged.next.components && carriesTypes))
        ? stagedConfig(config, staged)
        : undefined
    // Held until its files are in: another starting meanwhile waits.
    await db.locks.withLock(Locks.Schema, async () => {
      const content = (overtaken: Overtaken) =>
        db.locks.withLock(Locks.ContentTree, () =>
          db.transaction(async (tx) => {
            if (await overtaken(tx)) throw new DefinitionsMoving()
            const before = await currentSchemaState(tx)
            // Story 383: replacing a site that holds pages is a change marked as replacing everything.
            const replacing = replace ? await new ChangeRepository(tx).holdsPages() : false
            if (staged) await filesInTheWay(tx, stagedWrites(config, staged))
            const prune = replace ? await pruneSite(tx, set, replace, config.nodeId) : undefined
            if (staged?.next.schema || (staged?.next.components && carriesTypes)) {
              const report = await syncSchemaDirectory(
                tx,
                stagedConfig(config, staged),
                { nodeId: config.nodeId, revision: config.schemaRevision },
                // Story 424: a replace takes the file's schema whatever its version. One with
                // no schema is held to the version rules, or it would retire every type.
                {
                  running: true,
                  copied: true,
                  forceRetireTypes: Boolean(replace),
                  takeFiles: Boolean(replace) && carriesSchema,
                },
              )
              if (report.action === 'refused' || report.action === 'skipped-older')
                throw new InstallRefused([
                  replace && !carriesSchema
                    ? NO_SCHEMA
                    : `the schema this bundle carries was not applied: ${report.reason ?? report.action}${report.problems.length > 0 ? ` (${report.problems.map((p) => `${p.file}: ${p.message}`).join('; ')})` : ''}`,
                ])
              schemaAction = report.action
            }
            const udtPath = `${BUNDLE_SECTIONS.dictionary}.udt`
            const carriesDictionary = (carried.carries.dictionary ?? []).includes(udtPath)
            if (carriesDictionary || replace) {
              const repo = new DictionaryRepository(tx)
              const keeping = async (as: KeptDictionary) =>
                keepDictionary(runDir, writeDictionaryUdt(await dictionaryToUdt(repo)), as)
              await keeping('before')
              await heldDictionary(tx, async () => {
                if (replace)
                  for (const root of await repo.children(null)) await repo.delete(root.key)
                for (const path of carried.carries.dictionary ?? []) {
                  const file = carried.files.get(path)
                  if (!file) continue
                  const outcome = await importDictionaryUdt(tx, readFileSync(file, 'utf8'))
                  dictionary = {
                    imported: (dictionary?.imported ?? 0) + outcome.imported,
                    skipped: [...(dictionary?.skipped ?? []), ...outcome.skipped],
                  }
                }
              })
              await keeping('left')
            }
            // Story 459: its root page, once the schema its type may come in is here.
            const root = extension?.field.root
              ? await placeExtensionRoot(tx, extension, extension.field.root, config.nodeId)
              : undefined
            if (root && 'problem' in root) throw new InstallRefused([root.problem])
            const imported = await importBundle(tx, set, {
              ...prepared.options,
              ...(root ? { pagesUnder: root.node } : {}),
              ...(takeBundle.size > 0 ? { takeBundle } : {}),
              ...(prune ? { stood: prune.stood } : {}),
              publish: effective.publish ?? false,
              nodeId: config.nodeId,
              label: input.label,
              package: { name: bundle.package.packageName, version: bundle.package.version },
              ...(signature.signedBy ? { signedBy: signature.signedBy } : {}),
            })
            if (!imported.runId) throw new InstallRefused([], imported)
            if (extension) await recordExtensionItems(tx, extension, shippedPages, carried)
            if (prune) await recordPruned(tx, imported.runId, prune.pruned, await prune.finish())
            if (replacing) await new ChangeRepository(tx).markReplacing(imported.runId)
            // Story 731: a copy holds the changes the site it was taken from held.
            if (manifest.scope === 'site' && manifest.heldChanges)
              await new ChangeRepository(tx).heldWith(manifest.heldChanges, imported.runId)
            // Story 492: what it wrote that its change cannot carry is named on it.
            for (const file of [...(staged ? leftOutOfChange(plan, staged) : []), ...code])
              await new ChangeRepository(tx).item(imported.runId, {
                path: `${LEFT_OUT_PREFIX}${file.path}`,
                kind: 'page',
                class: 'none',
                before: null,
                after: file.action,
              })
            await recordWorkflowsSkipped(
              tx,
              label,
              withoutApproval,
              input.by ?? config.nodeId,
              imported.runId,
            )
            await noteImport(tx, {
              ...{ run: imported.runId, dir: basename(runDir), ...next },
              ...(taken ? { definitionsOut: { version: before.version, hash: before.hash } } : {}),
            })
            made = imported
            return imported
          }),
        )
      result = staged
        ? await onSettled(db, config, staged, Boolean(replace), (overtaken) =>
            holdingTypes(db, taken, () => content(overtaken)),
          )
        : await holdingTypes(db, taken, () => content(async () => false))
      await reached('import:committed')
      swapped = await swapImport(db, config, toFinish(result))
    })
  } catch (error) {
    const committed = Boolean(result?.runId)
    const failed = await afterFailure(db, config, { dir: basename(runDir), committed }, error)
    if (failed.tidy) {
      await undoStage()
      // Story 816: only a replace asks, of a site its operator has the whole of.
      if (error instanceof AccessPageError) return refuse([await error.said('everyone')], backup)
      if (error instanceof WorkspaceRefusedError) return refuse([error.message], backup)
      if (!(error instanceof InstallRefused)) throw error
      if (!error.result) return refuse(error.problems, backup)
      return outstanding(error.result.check, backup)
    }
    if (!failed.swapped) throw failed.error
    result = made
    swapped = failed.swapped
  }
  if (!result || !swapped) throw new Error(`The import's folder ${runDir} is gone.`)
  const runId = result.runId as string

  // ---- 3. What follows its files
  const {
    kept,
    code: codeInstalled,
    siteData,
    cleared,
    stayed,
  } = await finishImport(db, config, runId, swapped).catch((error: unknown) => {
    leaveImport(config, toFinish(result))
    throw failedAfter(error, importCutShort(runId))
  })
  await writeReport(db, result.check.findings, { source: 'transfer', scope: manifest.id })
  await new TransferAnswerRepository(db).clear(manifest.id)
  await recordInLedger(db, {
    name: `content import ${manifest.id}`,
    kind: 'transfer',
    durationMs: Math.round(performance.now() - started),
    appliedBy: config.nodeId,
    note: `run ${runId}, ${bundle.package.packageName}@${bundle.package.version}${replace ? `, --${replace}` : ''}`,
  })
  // The trusted signer's "last signed" on the Trusted signers list (story 316).
  if (signature.entryId)
    await new TrustedSignerRepository(db).signed(signature.entryId).catch(() => {})
  // A rollback on purpose is on the record.
  if (signature.downgraded)
    await recordAudit(db, {
      category: 'system',
      action: 'Downgrade',
      entityType: 'Site bundle',
      entityName: `${bundle.package.packageName}@${bundle.package.version}`,
      detail: `applied over ${signature.downgraded.from}, from the same signer, with --allow-downgrade`,
      source: 'request',
      userKey: null,
      userName: input.by ?? config.nodeId,
      ipAddress: null,
      forwardedFor: null,
    }).catch(() => {})
  return {
    bundle: summarise(bundle),
    backup,
    runId,
    check: result.check,
    blobs: placed,
    published: result.published.length,
    publishFailures: result.publishFailures,
    ...leftOutOf(bundle),
    ...(left.length > 0 ? { left } : {}),
    ...(result.timesLeft.length > 0 ? { timesLeft: result.timesLeft } : {}),
    ...(withoutApproval.length > 0 ? { withoutApproval } : {}),
    problems: [
      ...prepared.problems,
      ...(siteData?.failed ?? []).map((failure) => `site data not written for ${failure}`),
      ...(codeInstalled?.problems ?? []).map((problem) => `its code: ${problem}`),
      ...cleared.map(importCleared),
      ...(stayed.length > 0 ? [importStayed(runId, stayed)] : []),
    ],
    ...(siteData ? { siteData } : {}),
    ...(codeInstalled ? { code: codeInstalled } : {}),
    ...(leftOut.length > 0 ? { notStaged: leftOut } : {}),
    provenance,
    ...(signature.warning ? { signatureWarning: signature.warning } : {}),
    sections: staged
      ? {
          written: staged.written,
          replaced: [],
          schema: schemaAction ? { action: schemaAction } : undefined,
          dictionary,
        }
      : undefined,
    replacedFilesKept: staged ? kept : undefined,
    ...(media && media.replaced.length > 0 ? { mediaReplaced: media.replaced } : {}),
  }
}

export interface RevertedSections extends RestoredFiles {
  /** The schema sync after the swap back, when the run swapped schema in. */
  schema: string | undefined
  /** Whether the dictionary was put back as the run found it. */
  dictionary: boolean
  /** Story 985: the dictionary's items changed since that it left as they are, by name. */
  wordsKept?: string[]
  /** The code the run installed, put back: live after a restart. */
  code?: CodeRevert
  /** Story 490: the media files the run replaced, put back as they were. */
  media?: string[]
  /** Story 1140: those it left as they are. */
  mediaKept?: string[]
  /** Story 1139: the site's files and code changed since that it left as they are, by path. */
  filesKept?: string[]
  /** Story 1322: that not all of the import's files had gone in, where its undo is undone. */
  filesMissing?: string
  /** Story 1284: why types that it brought stay, where something made since uses them. */
  typesKept?: string
}

/** Puts the dictionary back as a run found it. */
async function putDictionaryBack(tx: Db, kept: string): Promise<void> {
  const repo = new DictionaryRepository(tx)
  for (const root of await repo.children(null)) await repo.delete(root.key)
  await importDictionaryUdt(tx, kept)
}

/**
 * Story 957: the install a run or a revert is of, whose folder holds what both put back; `again`
 * where reverting this one puts the install itself back.
 */
export async function sectionsOf(
  db: Db,
  runId: string,
): Promise<{ installed: string; again: boolean }> {
  const family = await familyOf(db, runId)
  const depth = family.find((run) => run.id === runId)?.depth ?? 0
  return { installed: family[0]?.id ?? runId, again: depth % 2 === 1 }
}

/** The dictionary a run's revert puts back, and what it would lose of it, where it kept one. */
async function dictionaryBack(db: Db, config: CromboloConfig, installed: string, again: boolean) {
  const back = keptDictionary(config, installed, again ? 'reverted' : 'before')
  if (back === undefined) return undefined
  // A revert of an earlier release left the dictionary as the run had found it.
  const left =
    keptDictionary(config, installed, 'left') ??
    (again ? keptDictionary(config, installed, 'before') : undefined)
  const now = writeDictionaryUdt(await dictionaryToUdt(new DictionaryRepository(db)))
  return { now, back, told: left !== undefined, ...dictionaryUndo(now, left, back) }
}

/** What an answer says of words changed since, and of an item with its file: `skip` keeps them. */
export interface DictionaryAnswer {
  resolutions?: Readonly<Record<string, RevertResolution>>
  resolveAll?: RevertResolution | undefined
  /** Of each file changed since that nothing else answers for (stories 1140, 1139). */
  changedFiles?: RevertResolution
}
/** Uninstalling asks nothing, so it keeps them. */
export const KEEPING_WORDS: DictionaryAnswer = {
  resolutions: { [DICTIONARY_SUBJECT]: 'skip' },
  changedFiles: 'skip',
}
export const keepsWords = ({ resolutions, resolveAll }: DictionaryAnswer) =>
  (resolutions?.[DICTIONARY_SUBJECT] ?? resolveAll) === 'skip'

/**
 * Story 789: refuses the files and dictionary a run's revert writes where they are in the way
 * of a scheduled workspace, before anything is put back. Answers what `revertRun` is to know of
 * them: what it would lose of the dictionary, where nothing says what to do with that, and the
 * types there will be.
 */
export async function askOfRevert(
  db: Db,
  config: CromboloConfig,
  runId: string,
  answer: DictionaryAnswer = {},
  /** Pages that go to the recycle bin with it, an extension's root. */
  alongside: readonly string[] = [],
): Promise<Pick<RevertOptions, 'asks' | 'types'>> {
  return (await revertAsks(db, config, runId, answer, alongside)).options
}

/** The same, with what the undo goes by once its content is back. */
export async function revertAsks(
  db: Db,
  config: CromboloConfig,
  runId: string,
  answer: DictionaryAnswer = {},
  alongside: readonly string[] = [],
): Promise<{ options: Pick<RevertOptions, 'asks' | 'types'>; asked: AskedOfRevert }> {
  const run = await sectionsOf(db, runId)
  const { installed, again } = run
  const { files, code } = await askedOfFiles(db, config, runId, run, answer, alongside)
  const going = [...files.put, ...files.asks]
  const writes = revertWrites(config, installed, again, going)
  await sensitiveFieldsAsked(db, config, writes)
  const { types, refused, used } = await typesReverted(db, config, runId, run, going)
  const changed = fileFindings([...files.asks, ...code.asks])
  const words = await dictionaryBack(db, config, installed, again)
  const asks =
    words &&
    words.changed.length > 0 &&
    (answer.resolutions?.[DICTIONARY_SUBJECT] ?? answer.resolveAll) === undefined
      ? [dictionaryFinding(words.changed, words.told)]
      : []
  const media = await mediaAsked(db, config, runId, answer)
  const answered = {
    options: {
      // What is asked of the files can change what the types are.
      asks: [
        ...[...asks, ...media.asks, ...changed],
        ...(refused !== undefined && files.asks.length === 0 ? [typesFinding(refused)] : []),
        ...(used ? [usedFinding(used)] : []),
      ],
      ...(types ? { types } : {}),
    },
    asked: {
      ...(words ? { dictionary: words.now } : {}),
      media: media.media,
      files: {
        ...filesAsked(files),
        ...(alongside.length > 0 ? { leaving: [...alongside] } : {}),
      },
      code: filesAsked(code),
    },
  }
  if (!(await anythingScheduled(db))) return answered
  await filesInTheWay(db, writes)
  if (words === undefined) return answered
  const kept = keepsWords(answer) ? words.keeping : words.back
  await tried(db, (tx) => heldDictionary(tx, () => putDictionaryBack(tx, kept)))
  return answered
}

/** Story 1140: the media files the undo puts back: those to ask about, and those that stay. */
async function mediaAsked(
  db: Db,
  config: CromboloConfig,
  runId: string,
  { resolutions, resolveAll, changedFiles }: DictionaryAnswer,
): Promise<{ asks: Finding[]; media: AskedOfRevert['media'] }> {
  const { installed, again } = await sectionsOf(db, runId)
  const dir = join(config.siteDir, RUN_BACKUP_DIR, installed)
  const nodes = new NodeRepository(db)
  const asks = new Map<string, Finding>()
  const media: AskedOfRevert['media'] = {}
  for (const file of await mediaBack(db, await mediaStoreFor(config), runId, dir, again)) {
    const { key, item, hash, changed } = file
    const said = (item && resolutions?.[item]) ?? resolveAll
    const stays = said === 'skip' || (said === undefined && changed && changedFiles === 'skip')
    media[key] = { ...(hash ? { hash } : {}), ...(stays ? { stays: true as const } : {}) }
    if (!changed || said !== undefined || changedFiles !== undefined) continue
    const subject = item ?? key
    const name = (item && (await nodes.byKey(item))?.text) || key
    asks.set(subject, mediaFinding(subject, name))
  }
  return { asks: [...asks.values()], media }
}

const mediaFinding = (key: string, name: string): Finding => ({
  kind: 'person',
  code: 'media-file-changed-since',
  subjectType: 'media',
  subjectKey: key,
  subjectName: name,
  propertyAlias: null,
  culture: null,
  message: `"${name}" has another file since the import; reverting puts the earlier one back`,
  link: null,
})

const typesFinding = (why: string): Finding => ({
  kind: 'blocking',
  code: 'types-not-taken',
  subjectType: 'file',
  subjectKey: 'schema',
  subjectName: 'The site’s types',
  propertyAlias: null,
  culture: null,
  message: `the site can’t take the types as reverting leaves their files: ${why}`,
  link: null,
})

const usedFinding = (used: RemovedInUse): Finding => ({
  ...typesFinding(''),
  code: 'type-used-since',
  subjectName: used.name,
  message: keepsImport(used),
})

/** What something done in the database gives, with the database left as it was. */
async function tried<T>(db: Db, work: (tx: Db) => Promise<T>): Promise<T> {
  const undone = new Error('undone')
  let given: { value: T } | undefined
  await db
    .transaction(async (tx) => {
      given = { value: await work(tx) }
      throw undone
    })
    .catch((error) => {
      if (error !== undone) throw error
    })
  return (given as { value: T }).value
}

/** Holds the types, and the items that taking a config's in writes again, in the order a sync does. */
const holdingTypes = <T>(
  db: Db,
  config: CromboloConfig | undefined,
  fn: () => Promise<T>,
): Promise<T> =>
  db.locks.withLock(Locks.Schema, () => {
    if (!config) return fn()
    const { schemaDir, componentsDir } = config
    return holdingWhatChanges(db, loadSchemaDirectory(schemaDir, { componentsDir }).set, fn)
  })

/** Reads the definitions a run's revert puts back into the database. */
async function syncReverted(
  db: Db,
  config: CromboloConfig,
  /** Whether they go in whatever their version, and the types no file was of before. */
  {
    stand,
    unfiled,
    only,
  }: {
    stand: boolean
    unfiled: readonly string[]
    /** No type goes that other items than these use. */
    only?: ReadonlySet<string>
  },
): Promise<SyncReport> {
  return syncSchemaDirectory(
    db,
    config,
    { nodeId: config.nodeId, revision: config.schemaRevision },
    // A type the install brought has content only in the bin by now, which is
    // what retiring it here is for.
    {
      running: true,
      copied: only !== undefined,
      known: only !== undefined,
      ...(only ? { leaving: only } : { forceRetireTypes: true }),
      takeFiles: stand,
      unfiled: new Set(unfiled),
    },
  )
}

/** Why a sync left the database with other types than the files; undefined where it didn't. */
const notTaken = ({ action, reason, problems }: SyncReport): string | undefined =>
  action !== 'refused' && action !== 'skipped-older'
    ? undefined
    : [reason ?? action, ...problems.map(({ file, message }) => `${file}: ${message}`)].join('; ')

/**
 * Whether the definitions are the site's files as they are, or still those a run left, so that
 * reverting it puts back those from before it whatever their version (stories 424, 1041, 1139). A
 * revert's are read once it is recorded.
 */
async function definitionsStand(db: Db, config: CromboloConfig, runId: string): Promise<boolean> {
  if (await filesInStep(db, config)) return true
  const run = await new TransferRunRepository(db).byId(runId)
  if (!run) return false
  const states = (await allSchemaStates(db)).filter(({ status }) => status === 'current')
  const own = states.find(({ id }) => id === run.schemaStateId)
  const left = run.revertsRunId ? (states.find(({ id }) => id > run.schemaStateId) ?? own) : own
  return left !== undefined && left.hash === (await currentSchemaState(db)).hash
}

/**
 * Story 1284: whether a run's types are in the database as it left them, and the files are as the
 * database was before it: it was stopped before they went in, so no file tells that they go.
 */
async function typesNeverFiled(db: Db, config: CromboloConfig, runId: string): Promise<boolean> {
  const run = await new TransferRunRepository(db).byId(runId)
  const states = (await allSchemaStates(db)).filter(({ status }) => status === 'current')
  const at = states.findIndex(({ id }) => id === run?.schemaStateId)
  const [before, left] = [states[at - 1], states[at]]
  if (!before || !left || before.hash === left.hash) return false
  return (
    left.hash === (await currentSchemaState(db)).hash &&
    (await filesAt(config, { version: before.version, hash: before.hash }))
  )
}

/** The items a run made, by key. */
const madeBy = async (db: Db, runId: string): Promise<ReadonlySet<string>> =>
  new Set(
    (await new TransferRunRepository(db).changes(runId)).flatMap(({ action, nodeKey }) =>
      action === 'create' ? [nodeKey] : [],
    ),
  )

/** The types there would be, or why they can't be taken and the types that are used. */
interface TypesTried {
  types?: ReadonlySet<string>
  refused?: string
  used?: SyncReport['removed']
}

/** The types there were once these definitions are taken in, with nothing kept. */
const typesTried = (
  db: Db,
  config: CromboloConfig,
  taking: Parameters<typeof syncReverted>[2],
): Promise<TypesTried> =>
  holdingTypes(db, config, () =>
    db.locks.withLock(Locks.ContentTree, () =>
      tried(db, async (tx) => {
        const report = await syncReverted(tx, config, taking)
        const refused = notTaken(report)
        return refused === undefined
          ? { types: await typesThere(tx) }
          : { refused, used: report.removed }
      }),
    ),
  )

/** Story 1041: the types there once a run's files are back, or why the site can't take them (story 1139). */
async function typesReverted(
  db: Db,
  config: CromboloConfig,
  runId: string,
  { installed, again }: { installed: string; again: boolean },
  files: readonly FileBack[],
): Promise<Omit<TypesTried, 'used'> & { used?: RemovedInUse }> {
  if (!files.some(({ path }) => isDefinitionKey(path))) {
    if (again || !(await typesNeverFiled(db, config, runId))) return {}
    const only = await madeBy(db, runId)
    const { used: [used] = [], ...tried } = await typesTried(db, config, {
      ...{ stand: true, unfiled: [], only },
    })
    return used ? { used } : tried
  }
  const taking = {
    stand: await definitionsStand(db, config, runId),
    unfiled: await unfiledTypes(db, config),
  }
  const definitions = definitionsReverted(config, installed, again, files)
  try {
    const { types, refused } = await typesTried(db, definitions.config, taking)
    return { ...(types ? { types } : {}), ...(refused === undefined ? {} : { refused }) }
  } finally {
    definitions.close()
  }
}

/**
 * What an install did beyond its content, undone once `revertRun` has put the
 * content back (story 105): the folders swapped back, the schema re-synced to
 * them, and the dictionary restored as the run found it. Each step is noted, so one
 * cut short goes on from there (story 1064). Undefined where `begin` made no revert.
 */
export async function sectionsAfter(
  db: Db,
  config: CromboloConfig,
  runId: string,
  /**
   * Answers the run that put the content back, which the files put back belong to (story 493),
   * having made it or found it. The schema lock is held from then until the files are back.
   */
  begin: () => Promise<{ run: string | undefined } | undefined>,
  answer: DictionaryAnswer = {},
  /** What was there as it asked, or what asks it under the lock; undefined where nothing kept that. */
  asks?: AskedOfRevert | (() => Promise<AskedOfRevert>),
): Promise<RevertedSections | undefined> {
  const { installed, again } = await sectionsOf(db, runId)
  let asked: AskedOfRevert | undefined
  const undone = async () => {
    const begun = await begin()
    if (!begun) return undefined
    const revertRunId = begun.run
    await reached('revert:committed')
    const dir = join(config.siteDir, RUN_BACKUP_DIR, installed)
    const progress = new RevertProgress(dir, revertRunId)
    const back = await filesAndWordsBack(db, config, {
      ...{ runId, revertRunId, installed, again, dir, progress },
      answer,
      asked,
    })
    return { revertRunId, dir, progress, back }
  }
  // Types put back write items again. On Postgres `begin` holds the pages to the end, so what
  // comes before them in the order is taken first (story 1069).
  const started = await db.locks.withLock(Locks.Schema, async () => {
    asked = typeof asks === 'function' ? await asks() : asks
    return swappedSections(config, installed).includes('schema') ||
      Object.keys(asked?.files?.put ?? {}).some(isDefinitionKey)
      ? holdingEveryItem(db, undone)
      : undone()
  })
  if (!started) return undefined
  // Not under the lock: installing the site's packages can take minutes.
  const { revertRunId, dir, progress, back } = started
  const told = (await progress.once('code', async () => {
    const { code } = await filesOfRevert(db, config, runId, { installed, again })
    return filesTold(code, asked?.code, answer)
  })) as FilesTold
  const code = await revertCode(config, installed, again, progress, told)
  const filesKept = [...(back.filesKept ?? []), ...told.kept]
  const media = await revertMedia(await mediaStoreFor(config), dir, again, progress, asked)
  if (revertRunId) await revertFinished(db, revertRunId)
  progress.over()
  const filesMissing = again ? await neverWhole(db, installed) : undefined
  return {
    ...back,
    ...(filesMissing ? { filesMissing } : {}),
    ...(media.put.length > 0 ? { media: media.put } : {}),
    ...(media.kept.length > 0 ? { mediaKept: media.kept } : {}),
    ...(filesKept.length > 0 ? { filesKept } : {}),
    ...(code.restored.length + code.removed.length > 0 ? { code } : {}),
  }
}

/** The same for a content already put back, by the run named. */
export async function revertSections(
  db: Db,
  config: CromboloConfig,
  runId: string,
  revertRunId?: string,
  answer: DictionaryAnswer = {},
): Promise<RevertedSections> {
  const begin = async () => ({ run: revertRunId })
  return (await sectionsAfter(db, config, runId, begin, answer)) as RevertedSections
}

/** The part of it done under the schema lock: folders, definitions, dictionary and the site's list of files. */
async function filesAndWordsBack(
  db: Db,
  config: CromboloConfig,
  revert: {
    runId: string
    revertRunId: string | undefined
    installed: string
    again: boolean
    dir: string
    progress: RevertProgress
    answer: DictionaryAnswer
    /** What was there when the undo asked. */
    asked?: AskedOfRevert | undefined
  },
): Promise<RevertedSections> {
  const { runId, revertRunId, installed, again, dir, progress, answer, asked } = revert
  const siteFiles = await siteFileSourceFor(db, config)
  await progress.step('looked', () =>
    reconcileSiteFiles(db, siteFiles, { by: config.nodeId, whole: true }),
  )
  // Moved whole by the release that began it: which files those are is told no longer.
  const folders = foldersMoving(config, installed, progress)
  const stand = await progress.once('stand', () => definitionsStand(db, config, runId))
  const told = (await progress.once('files', async () => {
    if (folders.length > 0) return { put: [], kept: [], unfiled: [] }
    const { files } = await filesOfRevert(db, config, runId, { installed, again })
    return {
      ...(await keepingTypesInUse(
        db,
        config,
        filesTold(files, asked?.files, answer),
        new Set(asked?.files?.leaving),
      )),
      unfiled: await unfiledTypes(db, config),
    }
  })) as FilesTold & { unfiled: string[] }
  const going = told.put.map(({ path }) => path)
  const files = await restoreSectionFiles(config, installed, again, progress, told)
  await announceFiles(db, config, folders.length > 0 ? folders : fileSectionsOf(going))
  let schema: string | undefined
  let typesKept: string | undefined
  if (folders.includes('schema') || going.some(isDefinitionKey)) {
    const { unfiled } = told
    const report = await syncReverted(db, config, { stand: stand === true, unfiled })
    const refused = notTaken(report)
    if (refused !== undefined)
      throw new CommandError(
        `The revert of ${runId} isn’t finished: its files are back, and the site can’t take the types they give. Once they can be taken it finishes when the site starts, or when it is run again.`,
        [refused],
      )
    schema = report.action
    await reached('revert:step')
    if (config.schemaStore) await publishSchema(config.schemaStore, config.schemaDir)
  }
  if (schema === undefined && !again && (await typesNeverFiled(db, config, runId))) {
    // What it made is in the bin by now, but for what was told to stay or came out again since.
    const only = new Set<string>()
    const report = await syncReverted(db, config, { stand: true, unfiled: [], only })
    const refused = notTaken(report)
    if (refused === undefined) schema = report.action
    else {
      const [used] = report.removed ?? []
      typesKept = used ? staysAfter(used) : `Its types stay: ${refused}`
      logger('revert').warning('{typesKept}', { typesKept })
    }
  }
  if (folders.length === 0 && existsSync(dir))
    await progress.step('noted files', () =>
      notePutBack(dir, 'files', told.put, sectionPlaces(config, installed, again)),
    )
  const words = await progress.once('words', async () => {
    const found = await dictionaryBack(db, config, installed, again)
    if (!found) return undefined
    // Each way, what the next revert puts back is what this one found.
    keepDictionary(dir, found.now, again ? 'before' : 'reverted')
    const told =
      keepsWords(answer) && found.changed.length > 0
        ? { put: found.keeping, kept: found.changed }
        : { put: found.back, kept: [] }
    if (asked?.dictionary === undefined) return told
    // Story 1140: nobody was asked of what came since, so it stays whatever was answered.
    const since = dictionaryUndo(found.now, asked.dictionary, told.put)
    return since.changed.length === 0
      ? told
      : { put: since.keeping, kept: [...new Set([...told.kept, ...since.changed])] }
  })
  if (words)
    await progress.step('put words', async () => {
      await db.transaction((tx) => putDictionaryBack(tx, words.put))
      const left = writeDictionaryUdt(await dictionaryToUdt(new DictionaryRepository(db)))
      keepDictionary(dir, left, 'left')
    })
  await reconcileSiteFiles(db, siteFiles, {
    ...(revertRunId ? { run: revertRunId } : {}),
    by: config.nodeId,
    whole: true,
  })
  await reached('revert:step')
  if (revertRunId) await markRunPending(db, revertRunId)
  else await unmarkRunPending(db, runId)
  return {
    ...files,
    schema,
    dictionary: words !== undefined,
    ...(told.kept.length > 0 ? { filesKept: told.kept } : {}),
    ...(words && words.kept.length > 0 ? { wordsKept: words.kept } : {}),
    ...(typesKept ? { typesKept } : {}),
  }
}
