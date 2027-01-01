/**
 * The pre-upgrade check: what would this change do to the data, and what does
 * it need? One function behind `crombolo upgrade check` and `crombolo types
 * check`. Read-only. docs/packaging-and-upgrades.md, "Three kinds of finding".
 */
import type { ContentTypeAggregate, PropertyTypeModel } from '@crombolo/core'
import {
  DEFAULT_BACKOFFICE_PATH,
  normaliseUuid,
  ObjectTypes,
  variesByCulture,
} from '@crombolo/core'
import {
  type AnswersLost,
  answersLostWords,
  blockMinimumMessage,
  blockMinimums,
  ContentTypeRepository,
  compareStates,
  cromboloPlan,
  currentSchemaState,
  type Db,
  DocumentRepository,
  dataTypeSettingsMigration,
  type FieldValue,
  type Finding,
  itemsLosingLanguages,
  itemsUsing,
  LanguageRepository,
  latestPreparedState,
  madeAgainApart,
  madeOfType,
  readLedger,
  SYSTEM_CONTENT_TYPES,
  SYSTEM_MEDIA_TYPES,
  SYSTEM_MEMBER_TYPE,
  settleStorage,
  standing,
} from '@crombolo/data'
import { propertyKeyFor, shippedPropertyKeys, typeKeyFor } from './keys.ts'
import type { LoadedSchema } from './load.ts'
import { allProperties, type SchemaContentType, type SchemaProperty } from './model.ts'
import {
  emptySyncReport,
  type SyncNode,
  type SyncOptions,
  type SyncReport,
  syncSchema,
  usedBy,
} from './sync.ts'
import {
  findConverter,
  hasOwnConverter,
  outputsOf,
  type ValueMigration,
} from './value-migrations.ts'

/** A value a field given another editor can't keep: only `--force` upgrades over one, whatever the policy. */
const VALUE_LOST = 'value-lost'

/** A type the files no longer have, with items out of the bin: only agreed to by name (story 1062). */
export const TYPE_IN_USE = 'type-removed-with-content'

/** Whether a finding stops the change until it is settled, whatever the site's policy. */
export const stopsChange = (finding: Pick<Finding, 'kind' | 'code'>): boolean =>
  finding.kind === 'blocking' || finding.code === VALUE_LOST

/** Findings that only say what will happen, with nothing to settle first. */
const SAID_ONLY = new Set([
  'framework-migration',
  'mandatory-unfilled',
  'type-renamed',
  'type-removed-from-binned',
  'property-renamed',
  'property-languages-dropped',
  'kept-as-text',
  'answers-removed',
])

/** The four classes, now `@crombolo/core`'s (story 382). */
export type { ChangeClass } from '@crombolo/core'

import type { ChangeClass } from '@crombolo/core'

export interface CheckOptions extends Omit<SyncOptions, 'dryRun' | 'status'> {
  /** `--set type.property=value`: a value to apply wherever the property is missing. */
  set?: Record<string, unknown>
  migrations?: readonly ValueMigration[]
  /** Where finding links point. */
  backOfficePath?: string
}

export interface CheckReport {
  findings: Finding[]
  /** Findings an upgrade must not proceed over (everything but the framework's own pending steps). */
  outstanding: Finding[]
  classification: ChangeClass
  /** The dry-run sync of the site diff. */
  sync: SyncReport
  frameworkPending: string[]
  /** Story 1256: what members have filled in that goes. */
  answers: readonly AnswersLost[]
  /** False when framework migrations are pending: the site part runs once they have. */
  siteChecked: boolean
}

/** The ledger name of an editor conversion, so a re-run knows it ran. */
export function conversionLedgerName(
  type: string,
  property: string,
  from: string,
  to: string,
): string {
  return `convert:${type}.${property}:${from}->${to}`
}

export interface AffectedProperty {
  type: SchemaContentType
  typeAggregate: ContentTypeAggregate
  property: SchemaProperty
  live: PropertyTypeModel | undefined
  /** The alias its values are under now: the one it had, for a property being renamed (story 976). */
  heldAs: string
  /** True when the property is newly mandatory on a type with content — or still pending from an early fix. */
  newlyMandatory: boolean
  /** True when the property has been mandatory and live all along. */
  liveMandatory: boolean
}

/** Every file property whose change needs data work, with what the database has now. */
export async function affectedProperties(
  db: Db,
  loaded: LoadedSchema,
): Promise<AffectedProperty[]> {
  // Relative to the database's own current state, so what an early fix created is still pending.
  const types = new ContentTypeRepository(db, { nodeState: await currentSchemaState(db) })
  const out: AffectedProperty[] = []
  // Story 928: where a property that keeps its key is now, for one moved to another type.
  const byKey = new Map(
    (await types.all()).flatMap((type) => type.properties.map((p) => [p.key, p] as const)),
  )
  for (const t of loaded.set.contentTypes) {
    const existing = t.key
      ? await types.byKey(t.key)
      : await types.byAlias(t.alias, { includeRetired: true })
    if (!existing) continue
    for (const p of allProperties(t)) {
      const own = p.key?.toLowerCase()
      const live =
        existing.properties.find((x) => x.key.toLowerCase() === own) ??
        existing.properties.find((x) => x.alias === p.alias)
      const incoming = !live?.mandatory || live.pending !== null
      const found = live ?? (own ? byKey.get(own) : undefined)
      const entry: AffectedProperty = {
        type: t,
        typeAggregate: existing,
        property: p,
        live: found,
        heldAs: found?.alias ?? p.alias,
        newlyMandatory: p.mandatory && incoming,
        liveMandatory: p.mandatory && !incoming,
      }
      if (entry.newlyMandatory || entry.liveMandatory) out.push(entry)
    }
  }
  return out
}

/** A type's node id plus every type that composes it, transitively: their documents carry its properties. */
export async function typeNodeIdsCarrying(db: Db, typeKey: string): Promise<number[]> {
  const rows = await db.q
    .withRecursive('carriers(id)', (qb) =>
      qb
        .selectFrom('node')
        .select('id')
        .where('unique_id', '=', typeKey)
        .union(
          qb
            .selectFrom('content_type_composition as c')
            .innerJoin('carriers as p', 'p.id', 'c.parent_content_type_id')
            .select('c.child_content_type_id as id'),
        ),
    )
    .selectFrom('carriers')
    .select('id')
    .execute()
  return rows.map((r) => Number(r.id))
}

const isEmpty = (value: unknown) => value === null || value === undefined || value === ''

/**
 * The languages an item lacks a required value in, of those it has; null for what every language
 * shares. An item in no language yet has the site's own.
 */
export function culturesLacking(
  values: ReadonlyArray<{ culture: string | null; value: unknown }>,
  varies: boolean,
  cultures: readonly string[],
): Array<string | null> {
  // Written before its language setting changes, it is carried to the new one (story 599).
  const has = (culture: string | null) =>
    values.some(
      (v) => (v.culture === culture || (v.culture === null) === varies) && !isEmpty(v.value),
    )
  return (varies ? cultures : [null]).filter((culture) => !has(culture))
}

/** The languages each item has, by its node; the default one where it names none (story 976). */
export async function culturesOf(
  db: Db,
  documents: ReadonlyArray<{ nodeId: number }>,
): Promise<(nodeId: number) => readonly string[]> {
  const [named, languages] = [
    await new DocumentRepository(db).languagesOfNodes(documents.map((d) => d.nodeId)),
    await new LanguageRepository(db).all(),
  ]
  const site = languages.filter((l) => l.isDefault).map((l) => l.isoCode)
  return (nodeId) => named.get(nodeId) ?? site
}

function documentLink(backOfficePath: string, key: string): string {
  return `${backOfficePath}/section/content/workspace/document/edit/${key}`
}

const LINKS = {
  document: documentLink,
  media: (path: string, key: string) => `${path}/section/media/workspace/media/edit/${key}`,
  member: (path: string, key: string) =>
    `${path}/section/member-management/workspace/member/edit/${key}`,
  element: (path: string, key: string) => `${path}/section/library/workspace/element/edit/${key}`,
}
type ItemKind = keyof typeof LINKS

const ITEM_KINDS: ReadonlyMap<string, ItemKind> = new Map([
  [ObjectTypes.Media, 'media'],
  [ObjectTypes.Member, 'member'],
  [ObjectTypes.Element, 'element'],
])

/** The items these are values of, by node. */
async function itemsOf(db: Db, values: readonly FieldValue[]) {
  const items = new Map<number, { key: string; name: string; type: ItemKind }>()
  const ids = [...new Set(values.map((v) => v.nodeId))]
  for (let i = 0; i < ids.length; i += 500)
    for (const row of await db.q
      .selectFrom('node')
      .select(['id', 'unique_id', 'text', 'node_object_type'])
      .where('id', 'in', ids.slice(i, i + 500))
      .execute())
      items.set(Number(row.id), {
        key: normaliseUuid(String(row.unique_id)),
        name: String(row.text ?? ''),
        type: ITEM_KINDS.get(normaliseUuid(String(row.node_object_type))) ?? 'document',
      })
  return (id: number) => items.get(id) as { key: string; name: string; type: ItemKind }
}

/**
 * What these files do to what items hold and which types they remove, from trying them: what
 * `check --fix` has converted already is left out.
 */
export async function goingLive(
  db: Db,
  loaded: LoadedSchema,
  node: SyncNode,
  options: CheckOptions,
): Promise<SyncReport> {
  // A type that can't go for what is made of it is a finding of its own.
  const how = { ...options, forceRetireTypes: true, dryRun: true, status: 'current' as const }
  return syncSchema(db, loaded, node, how)
}

/** The files refused as a whole, as a finding. */
export const syncRefused = ({ reason, problems }: SyncReport): Finding => ({
  kind: 'blocking',
  code: 'sync-refused',
  subjectType: 'file',
  subjectKey: 'schema',
  subjectName: 'schema/',
  propertyAlias: null,
  culture: null,
  message: [
    reason ?? 'the sync refused',
    ...problems.map(({ file, message }) => `${file}: ${message}`),
  ].join('; '),
  link: null,
})

export async function runCheck(
  db: Db,
  loaded: LoadedSchema,
  node: SyncNode,
  options: CheckOptions,
): Promise<CheckReport> {
  const findings: Finding[] = []
  const backOfficePath = options.backOfficePath ?? DEFAULT_BACKOFFICE_PATH
  const set = options.set ?? {}
  const migrations = options.migrations ?? []

  // ---- the framework's own steps
  // Ahead by steps that only add is no refusal: the boot that asks runs on it (story 468).
  const { pending: frameworkPending } = await standing(db, cromboloPlan)
  for (const name of frameworkPending)
    findings.push({
      kind: 'auto',
      code: 'framework-migration',
      subjectType: 'migration',
      subjectKey: name,
      subjectName: name,
      propertyAlias: null,
      culture: null,
      message: `framework migration ${name} will run at upgrade`,
      link: null,
    })

  // A database behind the framework's own schema cannot be read for the site
  // part yet; `--fix` and `upgrade` run those steps first, then check again.
  if (frameworkPending.length > 0) {
    if (frameworkPending.includes(dataTypeSettingsMigration.name))
      // One too old to be read yet is listed by the upgrade itself.
      for (const left of await blockMinimums(db).catch(() => []))
        findings.push({
          kind: 'auto',
          code: 'block-minimum',
          subjectType: 'property',
          subjectKey: left.key,
          subjectName: left.typeAlias,
          propertyAlias: left.alias,
          culture: null,
          message: blockMinimumMessage(left),
          link: null,
        })
    return {
      findings,
      outstanding: [],
      classification: 'none',
      sync: emptySyncReport('skipped-same', {
        reason: 'framework migrations pending; the site schema is checked once they have run',
      }),
      frameworkPending,
      answers: [],
      siteChecked: false,
    }
  }

  // ---- the files themselves, and what the sync would do
  const sync = await syncSchema(db, loaded, node, { ...options, dryRun: true, status: 'prepared' })
  for (const problem of sync.problems)
    findings.push({
      kind: 'blocking',
      code: 'schema-problem',
      subjectType: 'file',
      subjectKey: problem.file,
      subjectName: problem.file,
      propertyAlias: problem.path || null,
      culture: null,
      message: problem.message,
      link: null,
    })
  if (sync.action === 'refused' && sync.problems.length === 0) findings.push(syncRefused(sync))

  const types = new ContentTypeRepository(db)
  const docs = new DocumentRepository(db)
  const ledger = await readLedger(db)
  const ledgered = new Set(ledger.filter((r) => r.kind === 'value').map((r) => r.name))
  const prepared = await latestPreparedState(db)

  const tried = sync.action === 'refused' ? undefined : await goingLive(db, loaded, node, options)
  if (tried?.groupsRefused) findings.push(syncRefused(tried))
  const answers = tried?.answers ?? []
  for (const lost of answers)
    findings.push({
      kind: 'auto',
      code: 'answers-removed',
      subjectType: lost.field === null ? 'member-type' : 'property',
      subjectKey: lost.field === null ? lost.type : `${lost.type}.${lost.field}`,
      subjectName: lost.type,
      propertyAlias: lost.field,
      culture: null,
      message: answersLostWords(lost),
      link: null,
    })

  // ---- types removed while they have content; the shipped types need no file
  const shipped = new Set([
    ...SYSTEM_MEDIA_TYPES.map((t) => t.key),
    ...SYSTEM_CONTENT_TYPES.map((t) => t.key),
    SYSTEM_MEMBER_TYPE.key,
  ])
  const kinds = [
    {
      kind: 'document' as const,
      files: loaded.set.contentTypes,
      noun: 'content type',
      items: 'document(s)',
    },
    {
      kind: 'media' as const,
      files: loaded.set.mediaTypes ?? [],
      noun: 'media type',
      items: 'media item(s)',
    },
    {
      kind: 'member' as const,
      files: loaded.set.memberTypes ?? [],
      noun: 'member type',
      items: 'member(s)',
    },
  ]
  for (const { kind, files, noun, items } of kinds) {
    const repo = kind === 'document' ? types : new ContentTypeRepository(db, { kind })
    const inFiles = new Set(files.map((t) => t.alias.toLowerCase()))
    // A type renamed keeps its key (story 250): it is the same type under another alias.
    const keysInFiles = new Set(files.flatMap((t) => (t.key ? [t.key.toLowerCase()] : [])))
    const dbTypes = await db.q
      .selectFrom('content_type as ct')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .select(['n.unique_id', 'ct.alias'])
      .where('ct.retired_at', 'is', null)
      .where('n.node_object_type', '=', repo.objectType)
      .execute()
    for (const row of dbTypes) {
      const key = String(row.unique_id).toLowerCase()
      const renamedTo = !inFiles.has(String(row.alias).toLowerCase())
        ? files.find((t) => t.key?.toLowerCase() === key)
        : undefined
      if (renamedTo)
        findings.push({
          kind: 'auto',
          code: 'type-renamed',
          subjectType: `${kind}-type` as const,
          subjectKey: key,
          subjectName: renamedTo.alias,
          propertyAlias: null,
          culture: null,
          message: `${noun} "${row.alias}" is renamed "${renamedTo.alias}", keeping what is made of it`,
          link: null,
        })
      if (inFiles.has(String(row.alias).toLowerCase()) || keysInFiles.has(key) || shipped.has(key))
        continue
      const using = await itemsUsing(db, { key, kind })
      const { waiting, binnedBlocks } = using
      const binned = {
        kind: 'auto' as const,
        code: 'type-removed-from-binned',
        subjectType: `${kind}-type` as const,
        subjectKey: key,
        subjectName: String(row.alias),
        propertyAlias: null,
        culture: null,
        link: null,
      }
      if (binnedBlocks.length > 0)
        findings.push({
          ...binned,
          message: `${noun} "${row.alias}" was removed from schema/, and ${binnedBlocks.length} item(s) in the recycle bin have blocks of it, which aren’t shown until it is back`,
        })
      if (waiting.length > 0) {
        const more = waiting.length - 5
        const named = waiting.slice(0, 5).map(({ name }) => JSON.stringify(name))
        findings.push({
          ...binned,
          message: `${noun} "${row.alias}" was removed from schema/, and what is made of it in the recycle bin can’t be restored until it is back: ${named.join(', ')}${more > 0 ? ` and ${more} more` : ''}`,
        })
      }
      // As the files leave it, where they could be tried: a field may go with the type.
      const counted =
        tried?.action === 'would-apply'
          ? tried.removed?.find((one) => normaliseUuid(one.key) === normaliseUuid(key))?.counted
          : using.made.length + using.blocks.length > 0
            ? `${noun} "${row.alias}" was removed from schema/ but ${usedBy(using, items)}`
            : undefined
      if (counted === undefined) continue
      findings.push({
        kind: 'blocking',
        code: TYPE_IN_USE,
        subjectType: `${kind}-type` as const,
        subjectKey: key,
        subjectName: String(row.alias),
        propertyAlias: null,
        culture: null,
        message: counted,
        link: null,
      })
    }
  }

  // ---- properties renamed under their key (story 250), so a release says so
  for (const { kind, files, noun } of kinds)
    for (const t of files) {
      const typeKey = (t.key ?? typeKeyFor(kind, t.alias)).toLowerCase()
      const shippedKeys = shippedPropertyKeys(kind, t.alias)
      const inFile = new Map(
        allProperties(t).map((p) => [
          (p.key ?? propertyKeyFor(typeKey, p.alias, shippedKeys)).toLowerCase(),
          p.alias,
        ]),
      )
      const shared = new Set(
        allProperties(t)
          .filter((p) => !p.variesByCulture)
          .map((p) => p.alias),
      )
      const rows = await db.q
        .selectFrom('property_type as pt')
        .innerJoin('node as n', 'n.id', 'pt.content_type_id')
        .select(['pt.id', 'pt.unique_id', 'pt.alias', 'pt.variations'])
        .where('n.unique_id', '=', typeKey)
        .where('pt.retired_at', 'is', null)
        .execute()
      for (const row of rows) {
        const now = inFile.get(String(row.unique_id).toLowerCase())
        // Story 599: one no longer varying by language keeps the default language's value.
        const left = now ?? String(row.alias)
        if (variesByCulture(Number(row.variations)) && shared.has(left)) {
          const losing = await itemsLosingLanguages(db, Number(row.id))
          if (losing > 0)
            findings.push({
              kind: 'auto',
              code: 'property-languages-dropped',
              subjectType: 'property',
              subjectKey: String(row.unique_id).toLowerCase(),
              subjectName: t.alias,
              propertyAlias: left,
              culture: null,
              message: `property "${left}" of ${noun} "${t.alias}" no longer varies by language: ${losing} ${losing === 1 ? 'item loses' : 'items lose'} another language's text`,
              link: null,
            })
        }
        if (!now || now === row.alias) continue
        findings.push({
          kind: 'auto',
          code: 'property-renamed',
          subjectType: 'property',
          subjectKey: String(row.unique_id).toLowerCase(),
          subjectName: t.alias,
          propertyAlias: now,
          culture: null,
          message: `property "${row.alias}" of ${noun} "${t.alias}" is renamed "${now}", keeping its values`,
          link: null,
        })
      }
    }

  // ---- properties that need data: newly mandatory, or changing editor
  let breaking = false
  let dataRequiring = false
  for (const affected of await affectedProperties(db, loaded)) {
    const { type: t, property: p, typeAggregate, heldAs } = affected
    const carriers = await typeNodeIdsCarrying(db, typeAggregate.key)
    const documents = await docs.documentsOfTypes(carriers)
    const propertySubject = `${typeAggregate.key}:${p.alias}`
    const cultures = p.variesByCulture && p.mandatory ? await culturesOf(db, documents) : () => []
    const lacking = async (nodeId: number) =>
      culturesLacking(
        await docs.currentValuesByAlias(nodeId, [heldAs]),
        p.variesByCulture,
        cultures(nodeId),
      )

    if (affected.newlyMandatory && documents.length > 0) {
      dataRequiring = true
      const supplied = p.default !== undefined || set[`${t.alias}.${p.alias}`] !== undefined
      let missing = 0
      for (const doc of documents) {
        for (const culture of await lacking(doc.nodeId)) {
          missing += 1
          if (!supplied)
            findings.push({
              kind: 'person',
              code: 'mandatory-missing',
              subjectType: 'document',
              subjectKey: doc.key,
              subjectName: doc.name,
              propertyAlias: p.alias,
              culture,
              message: `"${p.name}" is required from ${loaded.set.version} and "${doc.name}"${culture ? ` (${culture})` : ''} has no value`,
              link: documentLink(backOfficePath, doc.key),
            })
        }
      }
      if (supplied && missing > 0)
        findings.push({
          kind: 'auto',
          code: 'mandatory-default',
          subjectType: 'property',
          subjectKey: propertySubject,
          subjectName: `${t.alias}.${p.alias}`,
          propertyAlias: p.alias,
          culture: null,
          message: `"${p.name}" is required and ${missing} value(s) will be filled with ${p.default !== undefined ? 'its default' : '--set'}`,
          link: null,
        })
    }

    // A live mandatory property a published page lacks: it will fail its next publish.
    // Reported for the dashboard, never a reason to refuse an upgrade.
    if (affected.liveMandatory) {
      for (const doc of documents) {
        if (!doc.published) continue
        for (const culture of await lacking(doc.nodeId)) {
          findings.push({
            kind: 'person',
            code: 'mandatory-unfilled',
            subjectType: 'document',
            subjectKey: doc.key,
            subjectName: doc.name,
            propertyAlias: p.alias,
            culture,
            message: `"${p.name}" is required and published page "${doc.name}"${culture ? ` (${culture})` : ''} has no value`,
            link: documentLink(backOfficePath, doc.key),
          })
        }
      }
    }
  }

  // ---- fields given another editor, of every kind of item and in blocks (story 975)
  const recasts = tried?.fields?.recasts ?? []
  const current = await currentSchemaState(db)
  const fixed =
    prepared !== undefined && prepared.id > current.id && compareStates(prepared, node) === 0
  const itemOf = await itemsOf(
    db,
    recasts.flatMap((r) => [...r.lost, ...(fixed ? r.converts : [])]),
  )
  for (const { was, is, lost, converts } of recasts) {
    if (!is.live) continue
    if (
      lost.length + converts.length === 0 &&
      ['nothing', undefined].includes(await madeOfType(db, was.typeAlias))
    )
      continue
    const kept = madeAgainApart({ was, is })
    breaking = true
    const property = {
      subjectType: 'property' as const,
      subjectKey: `${is.typeKey}:${is.alias}`,
      subjectName: `${is.typeAlias}.${is.alias}`,
      propertyAlias: is.alias,
      culture: null,
      link: null,
    }
    if (!findConverter(was.editor, is.editor)) {
      findings.push({
        ...property,
        kind: 'blocking',
        code: 'no-converter',
        message: `"${is.name}" changes editor from ${was.editor} to ${is.editor} and no converter exists; write one in schema/migrations/ or keep the editor`,
      })
      continue
    }
    const at = (value: FieldValue) => {
      const { key, name, type } = itemOf(value.nodeId)
      const { culture } = value
      return {
        name,
        said: culture ? ` (${culture})` : '',
        finding: {
          subjectType: type,
          subjectKey: key,
          subjectName: name,
          propertyAlias: is.alias,
          culture,
          link: LINKS[type](backOfficePath, key),
        },
      }
    }
    for (const value of lost) {
      const { name, said, finding } = at(value)
      const where = value.workspaceId === null ? '' : ' in a workspace'
      findings.push({
        ...finding,
        kind: 'person',
        code: kept || hasOwnConverter(was.editor, is.editor) ? 'value-conversion' : VALUE_LOST,
        message: `"${is.name}" on "${name}"${said}${where} cannot be converted from ${was.editor} to ${is.editor}: ${value.why}`,
      })
    }
    const converting = converts.filter((value) => value.workspaceId === null)
    if (fixed)
      for (const value of converting) {
        const { name, finding } = at(value)
        findings.push({
          ...finding,
          kind: 'auto',
          code: 'unconverted-value',
          message: `"${name}" was edited after the fix; "${is.name}" needs converting again — run check --fix`,
        })
      }
    else if (converting.length > 0)
      findings.push({
        ...property,
        kind: 'auto',
        code: 'value-conversion',
        message: `"${is.name}": ${converting.length} value(s) convert from ${was.editor} to ${is.editor}`,
      })
  }

  // ---- numbers and dates kept as text, as a data type made in the back office once was
  for (const { key, name, lost } of await settleStorage(db, { say: true })) {
    const items = await itemsOf(db, lost)
    const [first] = lost
    findings.push({
      kind: first ? 'person' : 'auto',
      code: 'kept-as-text',
      subjectType: 'data-type',
      subjectKey: key,
      subjectName: name,
      propertyAlias: null,
      culture: null,
      message: `"${name}" is kept as text, so a template is given text for it${
        first
          ? `: "${items(first.nodeId).name}" has a value that ${first.why}${lost.length > 1 ? `, and ${lost.length - 1} more` : ''}. Change that, then run check --fix`
          : '; check --fix and upgrade put it right'
      }`,
      link: `${backOfficePath}/section/settings/workspace/data-type/edit/${key}`,
    })
  }

  // ---- the site's value migrations
  for (const m of migrations) {
    const fileType = loaded.set.contentTypes.find((t) => t.alias === m.from.type)
    const existing = await types.byAlias(m.from.type, { includeRetired: true })
    if (!fileType || !existing) continue
    const targets = m.to.map((x) => x.property)
    const fileProps = allProperties(fileType).map((p) => p.alias)
    if (!targets.every((alias) => fileProps.includes(alias))) {
      findings.push({
        kind: 'blocking',
        code: 'migration-target-missing',
        subjectType: 'migration',
        subjectKey: m.id,
        subjectName: m.id,
        propertyAlias: null,
        culture: null,
        message: `migration ${m.id} writes to ${targets.join(', ')} but ${fileType.alias} does not define them all`,
        link: null,
      })
      continue
    }
    const carriers = await typeNodeIdsCarrying(db, existing.key)
    const documents = await docs.documentsOfTypes(carriers)
    const ran = ledgered.has(m.id)
    let convertible = 0
    for (const doc of documents) {
      for (const v of await docs.currentValuesByAlias(doc.nodeId, [m.from.property])) {
        if (v.value === null || v.value === undefined) continue
        let stale = false
        if (ran) {
          // Row order is the whole signal: a target written after this source
          // value is up to date. Requiring the prepared state as well reported
          // every surviving source value as stale once the cut-over had made that
          // state current, so re-running `upgrade` on an upgraded database refused.
          const targetsWritten = (await docs.currentValuesByAlias(doc.nodeId, targets)).some(
            (tv) => tv.rowId > v.rowId,
          )
          stale = !targetsWritten
          if (!stale) continue
        }
        try {
          outputsOf(
            m,
            m.convert(v.value, { documentKey: doc.key, culture: v.culture, segment: v.segment }),
          )
          if (stale)
            findings.push({
              kind: 'auto',
              code: 'unconverted-value',
              subjectType: 'document',
              subjectKey: doc.key,
              subjectName: doc.name,
              propertyAlias: m.from.property,
              culture: v.culture,
              message: `"${doc.name}" changed "${m.from.property}" after migration ${m.id} ran — run check --fix again`,
              link: documentLink(backOfficePath, doc.key),
            })
          else convertible += 1
        } catch (error) {
          findings.push({
            kind: 'person',
            code: 'value-migration',
            subjectType: 'document',
            subjectKey: doc.key,
            subjectName: doc.name,
            propertyAlias: m.from.property,
            culture: v.culture,
            message: `migration ${m.id} cannot convert "${m.from.property}" on "${doc.name}": ${(error as Error).message}`,
            link: documentLink(backOfficePath, doc.key),
          })
        }
      }
    }
    if (!ran) {
      dataRequiring = true
      findings.push({
        kind: 'auto',
        code: 'value-migration',
        subjectType: 'migration',
        subjectKey: m.id,
        subjectName: m.id,
        propertyAlias: m.from.property,
        culture: null,
        message: `migration ${m.id} moves ${convertible} value(s) from ${m.from.type}.${m.from.property} to ${targets.join(', ')}`,
        link: null,
      })
    }
  }

  const classification: ChangeClass = breaking
    ? 'breaking'
    : dataRequiring
      ? 'data-requiring'
      : sync.action === 'would-apply' || sync.action === 'applied'
        ? 'additive'
        : 'none'
  return {
    findings,
    outstanding: findings.filter((f) => !SAID_ONLY.has(f.code)),
    classification,
    sync,
    frameworkPending,
    answers,
    siteChecked: true,
  }
}
