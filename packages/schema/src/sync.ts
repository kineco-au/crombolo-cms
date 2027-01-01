/**
 * Files → database. Version-gated, locked, and never destructive: removal is
 * retirement, and a type with content refuses to disappear. The algorithm and
 * the multi-node rules are in docs/schema-as-code.md, "Synchronisation".
 */
import {
  type ContentTypeAggregate,
  type DataTypeModel,
  derivedKey,
  IdInUse,
  isRecast,
  ObjectTypes,
  type PropertyTypeModel,
  type StoredFormField,
  storageOnceGiven,
} from '@crombolo/core'
import {
  AliasOfDeletedType,
  type AnswersLost,
  answersLost,
  answersLostWords,
  appendCacheInstruction,
  appendSchemaState,
  BUILT_IN_MEDIA_TYPES,
  type ContentTypeKind,
  ContentTypeRepository,
  compareStates,
  currentSchemaState,
  DataTypeRepository,
  type Db,
  DbDate,
  DEFAULT_URL_OPTIONS,
  DeclaredGroupsRefused,
  EMAIL_DATA_TYPE_KEY,
  ensureSystemMediaTypes,
  type FieldForms,
  type FieldRecast,
  FieldsNotKept,
  FolderRepository,
  fieldForms,
  holdingItems,
  type ItemsUsing,
  itemsUsing,
  LanguageRepository,
  type Leaving,
  Locks,
  type LostField,
  latestPreparedState,
  lostOf,
  makeStateCurrent,
  memberForms,
  moveOvertakenMarkers,
  type NodeSchemaState,
  notAccepted,
  noteAddressesToRedirect,
  recastFields,
  recastInWorkspace,
  recastsOf,
  type SchemaStateRow,
  SensitiveFieldKept,
  SYSTEM_CONTENT_TYPES,
  SYSTEM_MEDIA_TYPES,
  SYSTEM_MEMBER_TYPE,
  sameUrlOptions,
  syncWorkflows,
  type UrlOptions,
  UserGroupRepository,
  updateSchemaStateHash,
  type WorkflowSyncReport,
  type WorkspaceScope,
  writeEnvironments,
  writeUrlOptions,
} from '@crombolo/data'
import { areaKeyIn, compileBlocks } from './blocks.ts'
import { BUILTIN_DATA_TYPES } from './builtin.ts'
import { type ReferenceKind, resolveConfig } from './config-references.ts'
import { fieldsSaved } from './fields-saved.ts'
import {
  areaKeyFor,
  dataTypeKeyFor,
  isDerived,
  propertyKeyFor,
  shippedPropertyKeys,
  typeKeyFor,
} from './keys.ts'
import { hashSchemaSet, type LoadedSchema, storedByEarlier } from './load.ts'
import {
  allProperties,
  type SchemaContentType,
  type SchemaDataType,
  type SchemaProblem,
  type SchemaProperty,
  typeFileKey,
} from './model.ts'
import { keysClaimed, namesTaken, renamedFirst } from './names-taken.ts'
import { startsOnOlderFiles, type WorkflowAhead } from './older-files.ts'
import { validateSchemaSet } from './validate.ts'
import { convertValue } from './value-migrations.ts'
import { newerByVersionAlone } from './version-alone.ts'
import { workflowVersion } from './workflows.ts'

export interface SyncNode extends NodeSchemaState {
  nodeId: string
}

export interface SyncOptions {
  mode: 'development' | 'production'
  /** Retire a type even though documents of it exist. */
  forceRetireTypes?: boolean
  /** Story 604: pages the same change deletes, by key: they do not keep their type. */
  leaving?: Leaving
  /**
   * A replace (story 424): the files are what the site is to be, so they are applied
   * though the database is at a newer version, or at the same one with other definitions.
   */
  takeFiles?: boolean
  /**
   * Story 1063: a type that only blocks use isn't refused here: whoever asks for this has pages
   * still to write, and asks `itemsUsing` once they are.
   */
  blocksLater?: boolean
  /** Goes ahead though what an item holds of a field given another editor is lost, as agreed to. */
  keepLost?: boolean
  /** Types, by key, that no file can be named for: these files say nothing of them (story 1166). */
  unfiled?: ReadonlySet<string>
  /** Fields, by key, a workspace took away and made again: what Main's held is kept as it was. */
  remade?: ReadonlySet<string>
  /**
   * Story 1256: refused where members have filled in more of what goes than these name, by
   * `AnswersLost.id`. Absent, nothing is asked: a deployment's files are what the site is to be.
   */
  answersAccepted?: readonly string[]
  /** Compute the report and roll back: `types check`. */
  dryRun?: boolean
  /**
   * `prepared` creates everything under a state no live node has reached, so it
   * is pending everywhere until `upgrade` makes the state current. Default current.
   */
  status?: 'prepared' | 'current'
  /** The release of the server that syncs, where it can say. */
  release?: string
  /** Story 1066: a running server's own change, rather than files a deployment brought. */
  running?: boolean
  /** Notes a change to how addresses are built, for whoever redirects the old ones (story 952). */
  redirects?: boolean
  /**
   * Whether the site's files are no longer what was read of them, or wait for a change that the
   * database has. Asked in the transaction, once they differ from it: then it is `overtaken`.
   */
  overtaken?: (tx: Db) => Promise<boolean>
  /** Story 552: groups are defined outside the site, so its group files are not read. */
  groupsManaged?: boolean
  /**
   * A workspace's sync (story 376): types and data types only, into its own copies.
   * No schema state, languages, URL options, workflows, user groups, folders,
   * template rows or cache instruction: those are the site's.
   */
  workspace?: WorkspaceScope
}

export interface RemovedInUse {
  key: string
  /** With the first few of the items by name, and with only how many. */
  says: string
  counted: string
  /** The type's own name, and those of all the items. */
  name: string
  items: readonly string[]
}

export type SyncAction = 'applied' | 'would-apply' | 'skipped-older' | 'skipped-same' | 'refused'

export interface SyncReportBase {
  /** Existing properties whose data type change was deferred to the cut-over (prepared syncs only). */
  deferred: string[]
}

/** A key the sync minted or recovered for an element whose file has none. */
export interface AssignedKey {
  file: string
  typeAlias: string
  /** Undefined for the type itself. */
  propertyAlias?: string
  /** A block grid's area, by where its block and it are in the data type's file (story 973). */
  area?: { block: number; area: number }
  key: string
  /** True when the key belongs to a retired property that was revived by alias. */
  revived: boolean
}

export interface SyncReport {
  action: SyncAction
  reason?: string
  problems: SchemaProblem[]
  state?: { id: number; version: string; revision: string }
  created: { types: number; properties: number; dataTypes: number; languages: number }
  updated: { types: number; dataTypes: number; languages: number }
  /** Fields kept under another alias: `article.summary to intro` (story 977). */
  renamed: string[]
  retired: string[]
  retiredTypes: string[]
  /** Data types whose file is gone (story 903), out of every list until a purge. */
  retiredDataTypes: string[]
  revived: string[]
  assignedKeys: AssignedKey[]
  deferred: string[]
  /** The fields as they were and are, and what that does to their values: a dry run's (story 975). */
  fields?: { before: FieldForms; after: FieldForms; recasts: FieldRecast[] }
  /** Set when the sync changed how URLs are built, so the old ones can be redirected. */
  urls?: { before: UrlOptions; after: UrlOptions }
  /** Set when a workflow changed, with what that did to requests in flight. */
  workflows?: WorkflowSyncReport
  /** Story 1224: the workflows Settings has otherwise than these files, which are from before. */
  workflowsAhead?: readonly WorkflowAhead[]
  /** The declared user groups this sync created or changed (story 228). */
  userGroups?: { created: string[]; updated: string[] }
  /** Story 1255: refused for a user group that names what the site does not have. */
  groupsRefused?: true
  /** Refused as these files aren't the site's any more, or not yet. */
  overtaken?: true
  /** The state holds 0.92's hash of these definitions, which the sync replaces with theirs (story 539). */
  rehashed?: true
  /** Story 677: refused in a workspace for a type it removes that items still use; `named` is how `reason` names them. */
  inUse?: {
    alias: string
    name: string
    items: Array<{ id: number; name: string }>
    named: string
  }
  /** Story 975: refused for what items hold in a field given another editor. */
  lost?: readonly LostField[]
  /** Story 1062: each type these files remove that items out of the bin still use. */
  removed?: readonly RemovedInUse[]
  /** Story 1256: what members filled in that goes: a dry run's, or what it was refused for. */
  answers?: readonly AnswersLost[]
  /** Story 854: refused for a sensitive field of a member type that whoever asks may not change. */
  sensitive?: SensitiveFieldKept
}

export const emptySyncReport = (
  action: SyncAction,
  extra: Partial<SyncReport> = {},
): SyncReport => ({
  action,
  problems: [],
  created: { types: 0, properties: 0, dataTypes: 0, languages: 0 },
  updated: { types: 0, dataTypes: 0, languages: 0 },
  renamed: [],
  retired: [],
  retiredTypes: [],
  retiredDataTypes: [],
  revived: [],
  assignedKeys: [],
  deferred: [],
  ...extra,
})

/** Composition dependencies first. Cycles were rejected by validation. */
function inCompositionOrder(types: readonly SchemaContentType[]): SchemaContentType[] {
  const byAlias = new Map(types.map((t) => [t.alias, t]))
  const done = new Set<string>()
  const out: SchemaContentType[] = []
  const visit = (t: SchemaContentType) => {
    if (done.has(t.alias)) return
    done.add(t.alias)
    for (const c of t.compositions) {
      const dep = byAlias.get(c)
      if (dep) visit(dep)
    }
    out.push(t)
  }
  for (const t of types) visit(t)
  return out
}

/** What Main has otherwise than its files, where nothing else is to be synced: fields' keys (story 933), compositions' order (story 936). */
async function bringInStep(tx: Db, set: LoadedSchema['set']): Promise<void> {
  await moveOvertakenMarkers(tx)
  for (const [kind, types] of [
    ['document', set.contentTypes],
    ['media', set.mediaTypes ?? []],
    ['member', set.memberTypes ?? []],
  ] as const) {
    const repo = new ContentTypeRepository(tx, { kind })
    await repo.takeFileKeys(
      types.map((type) => ({ alias: type.alias, properties: allProperties(type) })),
    )
    await repo.takeFileOrder(types)
  }
}

export async function syncSchema(
  db: Db,
  loaded: LoadedSchema,
  node: SyncNode,
  options: SyncOptions,
): Promise<SyncReport> {
  const report = await syncOnce(db, loaded, node, options)
  if (report.action !== 'refused' || !report.removed || report.lost) return report
  // Story 1062: refused for a type, it says what else would be in the way once that is agreed to.
  const tried = await syncOnce(db, loaded, node, {
    ...options,
    forceRetireTypes: true,
    dryRun: true,
  })
  const { fields } = await lostOf(db, tried.fields?.recasts ?? [])
  return {
    ...report,
    ...(tried.removed ? { removed: tried.removed } : {}),
    ...(fields.length > 0 ? { lost: fields } : {}),
  }
}

/**
 * Runs `fn` holding the items that taking these types in writes again. An install takes these
 * before its own locks, as whatever holds more than one takes them in the same order (story 1069).
 */
export const holdingWhatChanges = async <T>(
  db: Db,
  set: LoadedSchema['set'],
  fn: () => Promise<T>,
): Promise<T> => {
  const changing = set.contentTypes.map((type) => ({ type, properties: allProperties(type) }))
  return holdingItems(db, changing, fn, changing.length > 0 && (await fieldsChange(db, set)))
}

async function syncOnce(
  db: Db,
  loaded: LoadedSchema,
  node: SyncNode,
  options: SyncOptions,
): Promise<SyncReport> {
  const problems = [...loaded.problems, ...validateSchemaSet(loaded.set)]
  if (problems.length > 0)
    return emptySyncReport('refused', { reason: 'the schema has problems', problems })

  const set = loaded.set
  const hash = hashSchemaSet(set)
  const fileState: NodeSchemaState = { version: set.version, revision: node.revision }

  const removed: RemovedInUse[] = []
  // Neither a workspace nor a prepared sync writes the items of a Main type.
  const holding = <T>(work: () => Promise<T>): Promise<T> =>
    options.workspace || options.status === 'prepared' ? work() : holdingWhatChanges(db, set, work)

  return db.locks
    .withLock(Locks.Schema, () =>
      holding(() =>
        db.transaction(async (tx) => {
          const current = await currentSchemaState(tx, true)
          const workspace = options.workspace
          const prepared = workspace ? undefined : await latestPreparedState(tx)
          const preparedHere =
            prepared && prepared.id > current.id && compareStates(prepared, fileState) === 0
              ? prepared
              : undefined
          const status = options.status ?? 'current'
          // An early fix already created this state: a second fix is a no-op, and a
          // current sync of the same files is the cut-over.
          if (preparedHere && status === 'prepared' && preparedHere.hash === hash)
            return emptySyncReport('skipped-same', {
              state: {
                id: preparedHere.id,
                version: preparedHere.version,
                revision: preparedHere.revision,
              },
            })
          const cutOver = preparedHere !== undefined && status === 'current'
          if (
            !options.dryRun &&
            options.overtaken &&
            hash !== current.hash &&
            (await options.overtaken(tx))
          )
            return emptySyncReport('refused', {
              reason: 'the site’s files were being changed while they were read',
              overtaken: true,
            })
          const cmp = workspace ? 1 : compareStates(fileState, current)
          const neverSynced = current.hash === null
          if (cmp < 0 && !options.takeFiles)
            return emptySyncReport('skipped-older', {
              reason: `files are at ${fileState.version}+${fileState.revision}, database at ${current.version}+${current.revision}; running in compatibility mode`,
            })
          if (cmp === 0 && !neverSynced && !cutOver) {
            if (options.mode === 'production' && !options.takeFiles) {
              const ahead = await startsOnOlderFiles(
                tx,
                loaded,
                hash,
                current,
                options.dryRun === true,
              )
              if (ahead) {
                if (!options.dryRun) await bringInStep(tx, set)
                return emptySyncReport('skipped-same', {
                  reason:
                    'the files are from before a workflow was changed in Settings, which is kept',
                  workflowsAhead: ahead,
                })
              }
            }
            if (hash === current.hash) {
              if (!options.dryRun) await bringInStep(tx, set)
              return emptySyncReport('skipped-same')
            }
            // The hash an earlier release stored for these very definitions (stories 539, 630):
            // the state takes this release's, as nothing in it changed.
            if (storedByEarlier(current.hash, loaded, hash)) {
              if (!options.dryRun) {
                await updateSchemaStateHash(tx, current.id, hash)
                await bringInStep(tx, set)
              }
              const skipped = emptySyncReport('skipped-same', {
                reason: 'the definitions are those an earlier release stored',
                rehashed: true,
              })
              // Story 671: a workflow whose file leaves `publishersMaySkip` out reads it as off
              // now, which is what the gate must keep.
              if (!options.dryRun && !workspace && loaded.hashBySkipBefore) {
                const workflows = await syncWorkflows(
                  tx,
                  (set.workflows ?? []).map((workflow) => ({
                    workflow,
                    version: workflowVersion(workflow),
                  })),
                )
                if (workflows.changed.length > 0) skipped.workflows = workflows
              }
              return skipped
            }
            if (options.mode === 'production' && !options.takeFiles)
              return emptySyncReport('refused', {
                reason: `the definitions changed without a new version (still ${set.version}); \`crombolo site build\` or \`crombolo push\` from the site gives them one, or deploy with a newer revision. If one was changed on the site itself, such as a type, a language or a workflow in Settings, bring its file into the site's code first, or it is undone`,
              })
          }

          const nothingNew = newerByVersionAlone(loaded, node.revision, current)

          const report = emptySyncReport('applied')
          // A workspace's copies are written under the state Main is at: no new one.
          const state = workspace
            ? current
            : cutOver
              ? (preparedHere as SchemaStateRow)
              : await appendSchemaState(tx, {
                  version: set.version,
                  revision: node.revision,
                  hash,
                  status,
                  by: node.nodeId,
                  ...(status === 'current' && (options.running || nothingNew)
                    ? { raisedIn: options.release }
                    : {}),
                })
          report.state = { id: state.id, version: state.version, revision: state.revision }

          const fields = status === 'current' ? await fieldForms(tx, workspace?.id) : undefined
          const asksAnswers = options.dryRun === true || options.answersAccepted !== undefined
          const members = fields && !workspace && asksAnswers ? await memberForms(tx) : undefined
          const dataTypes = new DataTypeRepository(tx, workspace ? { workspace } : {})
          const typeFolders = new FolderRepository(
            tx,
            ObjectTypes.DocumentTypeContainer,
            ObjectTypes.DocumentType,
          )
          const dataTypeFolders = new FolderRepository(
            tx,
            ObjectTypes.DataTypeContainer,
            ObjectTypes.DataType,
          )
          const foldersThere = new Map<FolderRepository, Map<string, string>>()
          const folderKey = async (repo: FolderRepository, folder: string | undefined) => {
            const names = (folder ?? '').split('/').filter(Boolean)
            if (names.length === 0 || workspace) return null
            const there = foldersThere.get(repo) ?? (await repo.byPath())
            foldersThere.set(repo, there)
            const path = names.join('/')
            const key = there.get(path) ?? (await repo.ensurePath(names))
            if (key) there.set(path, key)
            return key
          }
          const types = new ContentTypeRepository(tx, workspace ? { workspace } : {})
          const languages = new LanguageRepository(tx)

          // Content types, then media types: one table, two kinds, the same rules.
          const kinds = [
            {
              name: 'document' as const,
              types: set.contentTypes,
              repo: types,
              folders: typeFolders,
              noun: 'content type',
              items: 'document(s)',
            },
            {
              name: 'media' as const,
              types: set.mediaTypes ?? [],
              repo: new ContentTypeRepository(tx, {
                kind: 'media',
                ...(workspace ? { workspace } : {}),
              }),
              folders: new FolderRepository(
                tx,
                ObjectTypes.MediaTypeContainer,
                ObjectTypes.MediaType,
              ),
              noun: 'media type',
              items: 'media item(s)',
            },
            {
              name: 'member' as const,
              types: set.memberTypes ?? [],
              // Story 540: the site's settings, never a workspace's: its keys are Main's.
              repo: new ContentTypeRepository(tx, { kind: 'member' }),
              folders: new FolderRepository(
                tx,
                ObjectTypes.MemberTypeContainer,
                ObjectTypes.MemberType,
              ),
              noun: 'member type',
              items: 'member(s)',
            },
          ]
          // ---- type keys, settled before anything is saved (story 161): a data
          // type's config may name a type this same change adds.
          const settledTypeKeys = new Map<string, Map<string, string>>()
          for (const kind of kinds) {
            const resolved = await resolveTypeKeys(kind.repo, kind.name, kind.types)
            settledTypeKeys.set(
              kind.name,
              new Map(kind.types.map((t) => [t.alias, resolved(t).key])),
            )
          }

          // A type named in a data type's config, by alias: one this change
          // settles, or one Crombolo ships.
          const typeByAlias = (alias: string, kind: ReferenceKind): string | undefined => {
            const k = kind === 'element' ? 'document' : kind
            const settled = settledTypeKeys.get(k)?.get(alias)
            if (settled) return settled
            const shipped =
              k === 'document'
                ? SYSTEM_CONTENT_TYPES.find((t) => t.alias === alias)
                : k === 'media'
                  ? (SYSTEM_MEDIA_TYPES.find((t) => t.alias === alias) ??
                    BUILT_IN_MEDIA_TYPES.find((t) => t.alias === alias))
                  : SYSTEM_MEMBER_TYPE.alias === alias
                    ? SYSTEM_MEMBER_TYPE
                    : undefined
            return shipped?.key
          }

          // ---- data types: built-ins are seeded; files add or override by alias
          const dataTypesThere = await dataTypes.byAliases(
            set.dataTypes.map((d) => d.alias),
            { includeRetired: true },
          )
          const dataTypesToSave: DataTypeModel[] = []
          const settled = new Set<string>()
          const saveDataTypes = () =>
            dataTypes.saveAll(dataTypesToSave.splice(0), (model, save) =>
              keptOwnId(model.alias as string, save),
            )
          const byOwnKey = new Map(
            (
              await dataTypes.byKeys(
                set.dataTypes.map((d) => d.key ?? dataTypeKeyFor(d.alias)),
                { includeRetired: true },
              )
            ).map((model) => [model.key.toLowerCase(), model]),
          )
          const keysOfFiles = new Map<string, string>()
          const itsOwn = (d: SchemaDataType) =>
            byOwnKey.get((d.key ?? dataTypeKeyFor(d.alias)).toLowerCase())
          for (const d of renamedFirst(set.dataTypes, (d) => itsOwn(d)?.alias)) {
            const there = dataTypesThere.get(d.alias)
            // One this change gives another alias frees this one, for a deleted one that had it.
            const freed = there !== undefined && settled.has(there.key)
            if (freed) await saveDataTypes()
            const found = freed ? await dataTypes.byAlias(d.alias, { includeRetired: true }) : there
            // A site's own `email`, by the key it had before one shipped (story 740), is
            // made in place of the built-in one while nothing uses that.
            const gives =
              !workspace &&
              found?.key === EMAIL_DATA_TYPE_KEY &&
              d.key !== undefined &&
              d.key.toLowerCase() !== found.key &&
              (await dataTypes.referencedBy(found.key)).length === 0 &&
              !(await dataTypes.usedInWorkspace(found.key))
            if (gives) await dataTypes.delete(found.key)
            // The one with its key is it, whatever has its alias now (story 1251).
            const own = itsOwn(d)
            const existing = gives ? undefined : (own ?? found)
            const builtin = BUILTIN_DATA_TYPES.find((b) => b.alias === d.alias)
            // A key this site has never had, for an alias it has, is that data
            // type: the row keeps its key and the file is given it (story 105).
            const rekeyed =
              d.key !== undefined &&
              existing !== undefined &&
              existing.key.toLowerCase() !== d.key.toLowerCase() &&
              own === undefined
            const expected = dataTypeKeyFor(d.alias)
            const key = (rekeyed ? existing?.key : d.key) ?? existing?.key ?? expected
            keysOfFiles.set(d.alias, key)
            // Written back only when the file needs it: a key no file without one would get.
            if ((!d.key && key.toLowerCase() !== expected.toLowerCase()) || rekeyed)
              report.assignedKeys.push({
                file: loaded.files.get(`data-type:${d.alias}`) ?? '',
                typeAlias: d.alias,
                key,
                revived: false,
              })
            // Blocks as tables and types by alias, compiled to the keys the editor reads.
            let config = d.config
            if (d.blocks) {
              const compiled = compileBlocks(
                key,
                d.blocks,
                (alias) => typeByAlias(alias, 'element'),
                {
                  config: Object.fromEntries(
                    (existing?.values ?? []).map(({ alias, value }) => [alias, value]),
                  ),
                  first: status === 'prepared',
                },
              ).config
              config = { ...config, ...compiled }
              for (const [block, { element, areas }] of d.blocks.entries())
                for (const [area, a] of (areas ?? []).entries()) {
                  const given = areaKeyIn(compiled, block, area)
                  if (!a.key && given && !isDerived(given, areaKeyFor(key, element, a.alias)))
                    report.assignedKeys.push({
                      file: loaded.files.get(`data-type:${d.alias}`) ?? '',
                      typeAlias: d.alias,
                      area: { block, area },
                      key: given,
                      revived: false,
                    })
                }
            }
            config = resolveConfig(d.editor, config, typeByAlias).config
            const parentKey = existing?.parentKey ?? (await folderKey(dataTypeFolders, d.folder))
            const dbType = storageOnceGiven(d.editor, existing)
            // As a field's: the old nodes still edit with the editor it has.
            if (
              status === 'prepared' &&
              existing &&
              (dbType !== existing.dbType || isRecast(existing.editorAlias, d.editor))
            ) {
              report.deferred.push(`${d.alias} (editor)`)
              // One brought back by the same change is there for the fields that name it.
              if (!(await dataTypes.byAlias(d.alias))) await dataTypes.save(existing)
              continue
            }
            settled.add(key.toLowerCase())
            dataTypesToSave.push({
              key,
              alias: d.alias,
              name: d.name,
              editorAlias: d.editor,
              editorUiAlias:
                d.editorUi ?? (builtin?.editor === d.editor ? builtin.editorUi : undefined) ?? null,
              dbType,
              values: Object.entries(config).map(([alias, value]) => ({ alias, value })),
              parentKey,
            })
            if (existing) report.updated.dataTypes += 1
            else report.created.dataTypes += 1
          }
          await saveDataTypes()
          const dataTypeKeyByAlias = new Map<string, string>()
          for (const [alias, { key }] of await dataTypes.byAliases([
            ...BUILTIN_DATA_TYPES.map((b) => b.alias),
            ...set.dataTypes.map((d) => d.alias),
          ]))
            dataTypeKeyByAlias.set(alias, keysOfFiles.get(alias) ?? key)

          // ---- languages: the site's, never a workspace's
          if (set.languages.length > 0 && !workspace) {
            const result = await languages.upsertAll(
              set.languages.map((l) => ({
                isoCode: l.iso,
                cultureName: l.name,
                isDefault: l.default,
                isMandatory: l.mandatory,
                fallbackIsoCode: l.fallback ?? null,
              })),
            )
            report.created.languages += result.created
            report.updated.languages += result.updated
          }

          // ---- how URLs are built: the files are the source, absent is the default.
          // Only a current sync moves it; a prepared one serves no URLs yet.
          if (status === 'current' && !workspace) {
            const urls = {
              hideTopLevel: set.urls?.hideTopLevel ?? DEFAULT_URL_OPTIONS.hideTopLevel,
            }
            const before = await writeUrlOptions(tx, urls)
            if (!sameUrlOptions(before, urls)) {
              report.urls = { before, after: urls }
              if (options.redirects) await noteAddressesToRedirect(tx, before)
            }
            // Story 387: the environments its values may vary for.
            await writeEnvironments(tx, set.environments ?? [])
            // Approval workflows likewise: only a current sync changes the rules
            // that pages are published under.
            const workflows = await syncWorkflows(
              tx,
              (set.workflows ?? []).map((workflow) => ({
                workflow,
                version: workflowVersion(workflow),
              })),
            )
            if (workflows.changed.length > 0) report.workflows = workflows
            // The user groups the files declare (story 228): what each is; where
            // it starts and who is in it stay this environment's.
            if (!options.groupsManaged) {
              const groups = await new UserGroupRepository(tx).syncDeclared(set.userGroups ?? [])
              if (groups.created.length > 0 || groups.updated.length > 0) report.userGroups = groups
            }
          }

          // Umbraco's fixed keys for the built-in media types' groups, so a site's
          // video.type.ts keeps the key Umbraco gave its "Video" group.
          const fixedGroupKeys = new Map([
            ...BUILT_IN_MEDIA_TYPES.flatMap((t) =>
              t.group ? [[`${t.alias}|${t.group.name}`, t.group.key] as const] : [],
            ),
            ...SYSTEM_CONTENT_TYPES.flatMap((t) =>
              t.tab ? [[`${t.alias}|${t.tab.name}`, t.tab.key] as const] : [],
            ),
          ])
          // Story 928: the files say where a property is, so one another type had is moved, whichever
          // is saved first. Until the cut-over old nodes edit it where it was.
          const saving = {
            ...(workspace ? {} : { sinceStateId: state.id }),
            takesProperties: true,
          }
          const claimed = new Map<string, string>()
          const wasOn = new Map<string, ContentTypeAggregate>()
          if (status === 'prepared')
            for (const { repo } of kinds)
              for (const type of await repo.all())
                for (const { key } of type.properties) wasOn.set(key, type)
          type Kind = (typeof kinds)[number]
          const retireThere = async (
            kind: Kind,
            { key, alias, name }: { key: string; alias: string; name: string },
          ) => {
            // Story 677: named, whatever is leaving, so a person knows which to change.
            const staying = await itemsStaying(tx, kind, key, options)
            if (staying.count > 0 && !options.forceRetireTypes)
              throw new SchemaSyncRefused(
                `${kind.noun} "${alias}" was removed but ${staying.counted}${staying.named}; keep it, or retire it once they have gone`,
                { alias, name, items: staying.items, named: staying.named },
              )
            await kind.repo.delete(key)
            report.retiredTypes.push(alias)
          }
          const retireInMain = async (kind: Kind, key: string, alias: string, name: string) => {
            const staying = await itemsStaying(tx, kind, key, options)
            const says = `${kind.noun} "${alias}" was removed from schema/ but ${staying.counted}`
            if (staying.count > 0)
              removed.push({
                key,
                says: `${says}${staying.named}`,
                counted: says,
                name,
                items: staying.items.map((item) => item.name),
              })
            if (staying.count > 0 && !options.forceRetireTypes)
              throw new SchemaSyncRefused(
                `${says}${staying.named}; restore the file, or retire it deliberately with \`crombolo types sync --force-retire-types\``,
              )
            await kind.repo.refuseSensitiveLoss(key)
            await tx.q
              .updateTable('content_type')
              .set({ retired_at: DbDate.toDb(new Date()) })
              .where('node_id', '=', (eb) =>
                eb.selectFrom('node').select('id').where('unique_id', '=', key),
              )
              .execute()
            report.retiredTypes.push(alias)
          }
          // Stories 1013, 1251: an alias is one type's at a time, so what leaves one goes before any is saved.
          const held = []
          for (const kind of kinds)
            if (!(workspace && kind.name === 'member'))
              for (const { key, alias, name } of await kind.repo.all())
                held.push({ kind, key, alias, name })
          const { going, yielding } = namesTaken(
            held,
            [...settledTypeKeys.values()].flatMap((keys) =>
              [...keys].map(([alias, key]) => ({ alias, key })),
            ),
          )
          for (const { type: leaving, by, joins } of going) {
            const { kind, ...type } = leaving
            if (joins && workspace && (await kind.repo.givesWayTo(type.key, by))) continue
            const alike = [...(settledTypeKeys.get(kind.name)?.values() ?? [])].some(
              (key) => key.toLowerCase() === by,
            )
            if (status === 'prepared')
              throw new SchemaSyncRefused(
                `"${type.alias}" is a ${kind.noun} on the site and another ${alike ? '' : 'kind of '}type in the files; release it under another alias, or remove the ${kind.noun} in a release before this one`,
              )
            if (workspace) await retireThere(kind, type)
            else await retireInMain(kind, type.key, type.alias, type.name)
          }
          for (const { kind, key } of yielding) await kind.repo.letGoOfAlias(key)
          for (const kind of kinds) {
            // A workspace holds no member type (story 540): it reads Main's.
            if (workspace && kind.name === 'member') continue
            // ---- types: resolve keys, then save in composition order, those that changed twice
            // (allowed children may reference types created later in the order)
            const typeKeyByAlias = new Map<string, string>(
              kind.name === 'media'
                ? SYSTEM_MEDIA_TYPES.map((t) => [t.alias, t.key])
                : kind.name === 'member'
                  ? [[SYSTEM_MEMBER_TYPE.alias, SYSTEM_MEMBER_TYPE.key]]
                  : SYSTEM_CONTENT_TYPES.map((t) => [t.alias, t.key]),
            )
            const aggregates: Array<{
              file: string
              type: SchemaContentType
              aggregate: ContentTypeAggregate
            }> = []
            const resolvedOf = await resolveTypeKeys(kind.repo, kind.name, kind.types)
            const retiredOf = await kind.repo.retiredPropertiesOf(
              kind.types.flatMap((t) => resolvedOf(t).existing?.key ?? []),
            )
            for (const t of inCompositionOrder(kind.types)) {
              const file = loaded.files.get(typeFileKey(kind.name, t.alias)) ?? ''
              const resolved = resolvedOf(t)
              const existing = resolved.existing
              const rekeyed = resolved.rekeyed
              const expected = typeKeyFor(kind.name, t.alias)
              const key = resolved.key
              if ((!t.key && key.toLowerCase() !== expected.toLowerCase()) || rekeyed)
                report.assignedKeys.push({ file, typeAlias: t.alias, key, revived: false })
              typeKeyByAlias.set(t.alias, key)
              const typeKey = key
              const retired = (existing && retiredOf.get(existing.key.toLowerCase())) ?? []
              const liveByAlias = new Map((existing?.properties ?? []).map((p) => [p.alias, p]))
              const liveByKey = new Map(
                (existing?.properties ?? []).map((p) => [p.key.toLowerCase(), p]),
              )
              const shippedProperties = shippedPropertyKeys(kind.name, t.alias)
              const derivedOf = (p: SchemaProperty) =>
                propertyKeyFor(typeKey, p.alias, shippedProperties)
              // Another field of the file's has them, renamed.
              const spokenFor = keysClaimed(allProperties(t), derivedOf, (key) =>
                liveByKey.has(key),
              )
              const free = <T extends { key: string }>(one: T | undefined): T | undefined =>
                one && !spokenFor.has(one.key.toLowerCase()) ? one : undefined

              const containers: ContentTypeAggregate['containers'] = []
              const properties: PropertyTypeModel[] = []
              let sortOrder = 0
              const resolveProperty = (
                p: SchemaProperty,
                containerKey: string | null,
              ): PropertyTypeModel[] => {
                let key = p.key
                let revived = false
                if (!key) {
                  const expectedKey = derivedOf(p)
                  const live =
                    liveByKey.get(expectedKey.toLowerCase()) ?? free(liveByAlias.get(p.alias))
                  const back = free(retired.find((r) => r.alias === p.alias))
                  key = live?.key ?? back?.key ?? expectedKey
                  revived = !live && back !== undefined
                  if (key.toLowerCase() !== expectedKey.toLowerCase())
                    report.assignedKeys.push({
                      file,
                      typeAlias: t.alias,
                      propertyAlias: p.alias,
                      key,
                      revived,
                    })
                  if (revived) report.revived.push(`${t.alias}.${p.alias}`)
                } else if (retired.some((r) => r.key === key)) {
                  report.revived.push(`${t.alias}.${p.alias}`)
                }
                const from = wasOn.get(key.toLowerCase())
                if (from !== undefined && from.key.toLowerCase() !== typeKey.toLowerCase()) {
                  report.deferred.push(`${t.alias}.${p.alias} (moved from ${from.alias})`)
                  return []
                }
                // Under a prepared state an existing property keeps its editor: the old
                // nodes still edit it, and the converted values wait for the cut-over.
                let dataTypeKey = dataTypeKeyByAlias.get(p.type) ?? ''
                const liveProperty =
                  liveByKey.get(key.toLowerCase()) ?? free(liveByAlias.get(p.alias))
                const had =
                  liveProperty ?? retired.find((r) => r.key.toLowerCase() === key.toLowerCase())
                if (status === 'prepared' && had && had.dataTypeKey !== dataTypeKey) {
                  report.deferred.push(`${t.alias}.${p.alias}`)
                  dataTypeKey = had.dataTypeKey
                }
                // Likewise a property becoming mandatory: old nodes must keep publishing.
                let mandatory = p.mandatory
                if (
                  status === 'prepared' &&
                  liveProperty &&
                  !liveProperty.mandatory &&
                  p.mandatory
                ) {
                  report.deferred.push(`${t.alias}.${p.alias} (mandatory)`)
                  mandatory = false
                }
                // And one that starts or stops varying by language: its values move with it.
                let variesByCulture = p.variesByCulture
                if (
                  status === 'prepared' &&
                  liveProperty &&
                  liveProperty.variesByCulture !== p.variesByCulture
                ) {
                  report.deferred.push(`${t.alias}.${p.alias} (language)`)
                  variesByCulture = liveProperty.variesByCulture
                }
                const model: PropertyTypeModel = {
                  key,
                  alias: p.alias,
                  name: p.name,
                  description: p.description ?? null,
                  dataTypeKey,
                  containerKey,
                  sortOrder: sortOrder++,
                  variesByCulture,
                  variesBySegment: p.variesBySegment,
                  variesByEnvironment: p.variesByEnvironment === true,
                  mandatory,
                  mandatoryMessage: p.mandatoryMessage ?? null,
                  regEx: p.regex ?? null,
                  sinceVersion: p.since ?? null,
                  regExMessage: p.regexMessage ?? null,
                  labelOnTop: p.labelOnTop,
                  memberCanView: p.memberCanView === true,
                  memberCanEdit: p.memberCanEdit === true,
                  isSensitive: p.sensitive === true,
                  searchable: p.searchable !== false,
                  siteSearch: p.siteSearch ?? 'normal',
                  formField: storedFormField(t, p),
                }
                return [model]
              }
              // Groups have no key in the file; they match an existing group of the same name.
              const existingContainers = existing?.containers ?? []
              const containerKeyFor = (
                name: string,
                parentKey: string | null,
                type: 'Tab' | 'Group' = parentKey ? 'Group' : 'Tab',
              ): string =>
                existingContainers.find(
                  (c) => c.name === name && (c.parentKey ?? null) === parentKey && c.type === type,
                )?.key ??
                fixedGroupKeys.get(`${t.alias}|${name}`) ??
                derivedKey(typeKey, type, parentKey ?? '', name)
              for (const p of t.properties) properties.push(...resolveProperty(p, null))
              let rootGroupOrder = 0
              for (const g of t.groups ?? []) {
                const groupKey = containerKeyFor(g.name, null, 'Group')
                containers.push({
                  key: groupKey,
                  name: g.name,
                  alias: g.alias ?? null,
                  type: 'Group',
                  sortOrder: rootGroupOrder++,
                  parentKey: null,
                })
                for (const p of g.properties) properties.push(...resolveProperty(p, groupKey))
              }
              let tabOrder = 0
              for (const tab of t.tabs) {
                const tabKey = containerKeyFor(tab.name, null)
                containers.push({
                  key: tabKey,
                  name: tab.name,
                  alias: tab.alias ?? null,
                  type: 'Tab',
                  sortOrder: tabOrder++,
                  parentKey: null,
                })
                for (const p of tab.properties) properties.push(...resolveProperty(p, tabKey))
                let groupOrder = 0
                for (const g of tab.groups) {
                  const groupKey = containerKeyFor(g.name, tabKey)
                  containers.push({
                    key: groupKey,
                    name: g.name,
                    alias: g.alias ?? null,
                    type: 'Group',
                    sortOrder: groupOrder++,
                    parentKey: tabKey,
                  })
                  for (const p of g.properties) properties.push(...resolveProperty(p, groupKey))
                }
              }
              const before = existing?.properties ?? []
              const ofType = {
                key,
                alias: t.alias,
                name: t.name,
                description: t.description ?? null,
                icon: t.icon,
                allowedAsRoot: t.allowAtRoot,
                variesByCulture: t.variesByCulture,
                variesBySegment: t.variesBySegment,
                isElement: t.isElement,
                allowedInLibrary: t.allowInLibrary,
                collectionKey: t.collection ? (dataTypeKeyByAlias.get(t.collection) ?? null) : null,
                sinceVersion: t.since ?? null,
                siteSearch: t.siteSearch !== false,
                siteSettings: t.siteSettings === true,
                leaveOutWhereMissing: t.leaveOutWhereMissing === true,
                formType: t.formType ?? null,
                seo: t.seo ?? null,
                cleanup: {
                  preventCleanup: t.cleanup.prevent,
                  keepAllVersionsNewerThanDays: t.cleanup.keepAllNewerThanDays ?? null,
                  keepLatestVersionPerDayForDays: t.cleanup.keepLatestPerDayForDays ?? null,
                },
                containers,
                compositions: t.compositions.map((alias) => ({
                  contentTypeKey: typeKeyByAlias.get(alias) ?? '',
                  compositionType: 'Composition' as const,
                })),
                allowedContentTypes: [],
                parentKey:
                  t.folder !== undefined
                    ? await folderKey(kind.folders, t.folder)
                    : (existing?.parentKey ?? null),
              }
              if (existing) report.updated.types += 1
              else report.created.types += 1
              const does = fieldsSaved(properties, before, status === 'prepared')
              const said = (alias: string) => `${t.alias}.${alias}`
              report.created.properties += does.created
              if (status === 'prepared') {
                // Old nodes keep editing each until the cut-over renames or retires it.
                const now = new Map(does.renamed)
                for (const { alias } of before)
                  if (now.has(alias))
                    report.deferred.push(`${said(alias)} (rename to ${now.get(alias)})`)
                  else if (does.retired.includes(alias))
                    report.deferred.push(`${said(alias)} (retire)`)
                const waits = new Set(does.waiting.map(({ alias }) => said(alias)))
                report.deferred.push(...[...waits].map((field) => `${field} (new)`))
                report.revived = report.revived.filter((field) => !waits.has(field))
                report.assignedKeys = report.assignedKeys.filter(
                  ({ typeAlias, propertyAlias }) => !waits.has(`${typeAlias}.${propertyAlias}`),
                )
              } else {
                report.renamed.push(...does.renamed.map(([from, to]) => `${said(from)} to ${to}`))
                report.retired.push(...does.retired.map(said))
              }
              // What the new files don't have stands after what they do.
              const filed = new Set<PropertyTypeModel>(properties)
              const fields = does.saved.map((p) =>
                filed.has(p) ? p : { ...p, sortOrder: sortOrder++ },
              )
              aggregates.push({ file, type: t, aggregate: { ...ofType, properties: fields } })
            }
            for (const { type, aggregate } of aggregates)
              for (const { key, alias } of aggregate.properties) {
                const owner = claimed.get(key.toLowerCase())
                if (owner && !owner.startsWith(`${type.alias}.`))
                  throw new SchemaSyncRefused(
                    `property "${alias}" of "${type.alias}": key already used by "${owner}"`,
                  )
                claimed.set(key.toLowerCase(), `${type.alias}.${alias}`)
              }
            await kind.repo.saveAll(
              aggregates.map(({ type, aggregate }) => ({
                ...aggregate,
                allowedContentTypes: type.allowChildren.map((alias, sortOrder) => ({
                  contentTypeKey: typeKeyByAlias.get(alias) ?? '',
                  sortOrder,
                })),
              })),
              saving,
              ({ alias }, save) => keptOwnId(alias, save),
            )

            // ---- types in the database but not in files: retire, unless they have content
            const inFiles = new Set(typeKeyByAlias.values())
            if (workspace) {
              // The workspace's own view: a type its files no longer hold is retired there.
              for (const listed of await kind.repo.all()) {
                const key = listed.key.toLowerCase()
                if (inFiles.has(key) || options.unfiled?.has(key)) continue
                if (SYSTEM_MEDIA_TYPES.some((t) => t.key === key)) continue
                if (key === SYSTEM_MEMBER_TYPE.key) continue
                if (SYSTEM_CONTENT_TYPES.some((t) => t.key === key)) continue
                await retireThere(kind, listed)
              }
              continue
            }
            const dbTypes = await tx.q
              .selectFrom('content_type as ct')
              .innerJoin('node as n', 'n.id', 'ct.node_id')
              .select(['n.unique_id', 'n.text', 'ct.alias'])
              .where('ct.retired_at', 'is', null)
              .where('n.node_object_type', '=', kind.repo.objectType)
              .execute()
            for (const row of dbTypes) {
              const key = String(row.unique_id).toLowerCase()
              if (inFiles.has(key) || options.unfiled?.has(key)) continue
              // Shipped with the framework: present whether or not a file defines it.
              if (SYSTEM_MEDIA_TYPES.some((t) => t.key === key)) continue
              if (key === SYSTEM_MEMBER_TYPE.key) continue
              if (SYSTEM_CONTENT_TYPES.some((t) => t.key === key)) continue
              if (status === 'prepared') {
                report.deferred.push(`${row.alias} (retire type)`)
                continue
              }
              await retireInMain(kind, key, String(row.alias), String(row.text ?? row.alias))
            }
          }

          // Story 903: a data type is retired with its file, as a type is; what ships has none.
          if (!workspace) {
            const inFiles = new Set([...keysOfFiles.values()].map((key) => key.toLowerCase()))
            for (const { key, alias } of await dataTypes.all()) {
              if (!alias || inFiles.has(key.toLowerCase())) continue
              if (BUILTIN_DATA_TYPES.some((b) => b.alias === alias)) continue
              if ((await dataTypes.typesUsing(key)).length > 0) continue
              if (await dataTypes.usedInWorkspace(key)) continue
              if (status === 'prepared') {
                report.deferred.push(`${alias} (retire data type)`)
                continue
              }
              await dataTypes.retire(key)
              report.retiredDataTypes.push(alias)
            }
          }

          // Folder holds whichever built-in media types the site now has (story 180),
          // in this transaction so no node sees the new state before Folder does.
          // A file that defines Folder says itself what it allows.
          if (workspace) {
            if (options.dryRun) throw new DryRun(report)
            if (fields) await recastInWorkspace(tx, workspace.id, fields, convertValue)
            return report
          }
          if (fields) {
            const how = { convert: convertValue, ...(cutOver ? { since: state.id } : {}) }
            if (options.dryRun) {
              const after = await fieldForms(tx)
              const recasts = await recastsOf(tx, fields, after, how)
              report.fields = { before: fields, after, recasts }
            } else
              await recastFields(tx, fields, {
                ...how,
                keepLost: options.keepLost === true,
                ...(options.remade ? { remade: options.remade } : {}),
              })
          }
          if (members) {
            const lost = await answersLost(tx, members, await memberForms(tx))
            if (lost.length > 0) report.answers = lost
            const asks = options.dryRun ? [] : notAccepted(lost, options.answersAccepted)
            if (asks.length > 0) throw new AnswersNotAccepted(asks)
          }
          if (!(set.mediaTypes ?? []).some((t) => t.alias.toLowerCase() === 'folder'))
            await ensureSystemMediaTypes(tx, { linkFolderChildren: true })
          if (cutOver) {
            await makeStateCurrent(tx, state.id)
            await updateSchemaStateHash(tx, state.id, hash)
          }
          if (status === 'current') await moveOvertakenMarkers(tx)
          await appendCacheInstruction(tx, {
            kind: 'schema',
            payload: { stateId: state.id },
            by: node.nodeId,
          })
          if (options.dryRun) throw new DryRun(report)
          return removed.length > 0 ? { ...report, removed } : report
        }),
      ),
    )
    .catch((error: unknown) => {
      if (error instanceof SchemaSyncRefused)
        return emptySyncReport('refused', {
          reason: error.message,
          ...(error.inUse ? { inUse: error.inUse } : {}),
          ...(removed.length > 0 ? { removed } : {}),
        })
      if (error instanceof DryRun)
        return {
          ...error.report,
          action: 'would-apply' as const,
          ...(removed.length > 0 ? { removed } : {}),
        }
      if (error instanceof AliasOfDeletedType)
        return emptySyncReport('refused', { reason: error.message })
      if (error instanceof DeclaredGroupsRefused)
        return emptySyncReport('refused', { reason: error.message, groupsRefused: true })
      if (error instanceof FieldsNotKept)
        return emptySyncReport('refused', {
          reason: error.message,
          lost: error.lost,
          ...(removed.length > 0 ? { removed } : {}),
        })
      if (error instanceof AnswersNotAccepted)
        return emptySyncReport('refused', { reason: error.message, answers: error.answers })
      if (error instanceof SensitiveFieldKept)
        return emptySyncReport('refused', { reason: error.message, sensitive: error })
      throw error
    })
}

/** Whether a field of the site's is given another data type, or a data type another editor. */
async function fieldsChange(db: Db, set: LoadedSchema['set']): Promise<boolean> {
  const rows = await db.q
    .selectFrom('property_type as p')
    .innerJoin('data_type as d', 'd.node_id', 'p.data_type_id')
    .innerJoin('content_type as ct', 'ct.node_id', 'p.content_type_id')
    .select(['ct.alias as type', 'p.unique_id', 'p.alias', 'd.alias as data_type'])
    .select(['d.editor_alias', 'd.db_type'])
    .where('ct.workspace_id', 'is', null)
    .execute()
  const editors = new Map(set.dataTypes.map((d) => [d.alias, d.editor]))
  const fields = new Map<string, string>()
  for (const type of [...set.contentTypes, ...(set.mediaTypes ?? []), ...(set.memberTypes ?? [])])
    for (const p of allProperties(type)) {
      fields.set(`${type.alias}.${p.alias}`, p.type)
      if (p.key) fields.set(p.key.toLowerCase(), p.type)
    }
  return rows.some((row) => {
    const held = String(row.data_type)
    const given =
      fields.get(String(row.unique_id).toLowerCase()) ?? fields.get(`${row.type}.${row.alias}`)
    if (given !== undefined && given !== held) return true
    const editor = editors.get(held)
    const now = { editorAlias: String(row.editor_alias), dbType: String(row.db_type) }
    return (
      editor !== undefined &&
      (isRecast(now.editorAlias, editor) || storageOnceGiven(editor, now) !== now.dbType)
    )
  })
}

/** Runs a definition's save, refused by its alias where something that isn't one has its id. */
async function keptOwnId<T>(alias: string, save: () => Promise<T>): Promise<T> {
  try {
    return await save()
  } catch (error) {
    if (!(error instanceof IdInUse)) throw error
    throw new SchemaSyncRefused(
      `"${alias}": its id is already in use by something else. Give it another key.`,
    )
  }
}

export class SchemaSyncRefused extends Error {
  constructor(
    message: string,
    readonly inUse?: SyncReport['inUse'],
  ) {
    super(message)
  }
}

/** Members have filled in what would go, and nobody said that it may. */
class AnswersNotAccepted extends Error {
  constructor(readonly answers: readonly AnswersLost[]) {
    super(answers.map(answersLostWords).join(' '))
  }
}

/** How many items use a type, made of it or with blocks of it. */
export function usedBy(
  { made, blocks }: Pick<ItemsUsing, 'made' | 'blocks'>,
  items: string,
): string {
  return [
    ...(made.length > 0 ? [`${made.length} ${items} of it exist`] : []),
    ...(blocks.length > 0 ? [`${blocks.length} item(s) have blocks of it`] : []),
  ].join(' and ')
}

/** The items that keep a type, how many there are in words, and the first few by name. */
async function itemsStaying(
  db: Db,
  { name, items }: { name: ContentTypeKind; items: string },
  key: string,
  { workspace, leaving, blocksLater }: SyncOptions,
): Promise<{
  count: number
  counted: string
  named: string
  items: Array<{ id: number; name: string }>
}> {
  const using = await itemsUsing(
    db,
    { key, kind: name },
    { ...(workspace ? { workspace } : {}), ...(leaving ? { leaving } : {}) },
  )
  if (blocksLater) using.blocks = []
  const all = [...using.made, ...using.blocks]
  const few = all.slice(0, 5).map((item) => JSON.stringify(item.name))
  const more = all.length - few.length
  return {
    count: all.length,
    counted: usedBy(using, items),
    items: all,
    named: all.length > 0 ? ` (${few.join(', ')}${more > 0 ? ` and ${more} more` : ''})` : '',
  }
}

/**
 * Each type's key (story 161): the file's, else the shipped or derived one where a row
 * has it, else that of the row that has its alias, else the shipped or derived one. A key this site has never had, for an alias it
 * has and no other file claims, is that type: the row keeps its key, and the
 * file is given it (story 105).
 */
async function resolveTypeKeys(
  repo: ContentTypeRepository,
  kind: 'document' | 'media' | 'member',
  types: readonly SchemaContentType[],
): Promise<
  (t: SchemaContentType) => {
    existing: ContentTypeAggregate | undefined
    key: string
    rekeyed: boolean
  }
> {
  const derived = (t: SchemaContentType) => typeKeyFor(kind, t.alias)
  const byKey = new Map(
    (await repo.byKeys(types.map((t) => t.key ?? derived(t)))).map((type) => [
      type.key.toLowerCase(),
      type,
    ]),
  )
  const keyed = (t: SchemaContentType) => byKey.get((t.key ?? derived(t)).toLowerCase())
  const claimed = keysClaimed(types, derived, (key) => byKey.has(key))
  const byAlias = await repo.byAliases(types.filter((t) => !keyed(t)).map((t) => t.alias))
  return (t) => {
    const own = keyed(t)
    const there = byAlias.get(t.alias)
    const named = there && !claimed.has(there.key.toLowerCase()) ? there : undefined
    const existing = own ?? named
    const rekeyed = t.key !== undefined && !own && named !== undefined
    const key = (rekeyed ? existing?.key : t.key) ?? existing?.key ?? derived(t)
    return { existing, key, rekeyed }
  }
}

/** A field of a form's type as it is stored; null for one that says nothing more, or any other type's. */
function storedFormField(type: SchemaContentType, p: SchemaProperty): StoredFormField | null {
  if (!type.formType || (!p.formField && !p.sensitive)) return null
  return { ...p.formField, ...(p.sensitive ? { sensitive: true } : {}) }
}

class DryRun extends Error {
  constructor(readonly report: SyncReport) {
    super('dry run')
  }
}
