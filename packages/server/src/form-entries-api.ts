/**
 * Form entries as the back office's Forms → Entries and the remote protocol both answer
 * them (story 243): who may read, manage and see the sensitive values of them, every entry
 * as CSV, and deleting entries, by id or by what a field holds, always audited.
 */
import type { Principal } from '@crombolo/api-management/domain'
import { FormPermissions, hasAccessToSensitiveData } from '@crombolo/core'
import {
  type Db,
  type FormEntry,
  type FormEntryQuery,
  FormEntryRepository,
  MediaAccessRepository,
  UserRepository,
} from '@crombolo/data'
import { recordAudit } from './adapters/audit.ts'
import { type EntriesCsvResult, entriesCsv } from './entries-csv.ts'
import { type EntryForm, heldBack, keptFields } from './entry-forms.ts'
import type { MediaFileStore } from './media-files.ts'

/**
 * What a person may do with entries: read them, manage them, see the sensitive values. Managing
 * needs the sensitive values too (story 854), whichever of their groups gives each; an extension
 * acting as itself is never given them, so its grant to change entries stands alone.
 */
export function entryAccess(principal: Principal) {
  const may = (verb: string) => principal.isAdmin || principal.permissions.includes(verb)
  // The group alias still counts: `sensitiveData` is how Umbraco carries this.
  const sensitive =
    may(FormPermissions.EntriesSensitive) || hasAccessToSensitiveData(principal.groups ?? [])
  return {
    read: may(FormPermissions.EntriesRead),
    manage:
      may(FormPermissions.EntriesManage) && (sensitive || principal.id.startsWith('extension:')),
    sensitive,
  }
}

/** Why a change to entries is refused to someone who may not make it. */
export const entriesRefusal = (does: 'add' | 'delete' | 'review'): string =>
  `This user may not ${does} form entries, which needs seeing sensitive answers too.`

const PAGE = 1000

/** What narrows a CSV of a form's entries. */
type EntriesWanted = Pick<FormEntryQuery, 'libraryKey' | 'pageKey' | 'from' | 'to'>

/** Every entry of a form that matches, in pages, newest first, spam left out as the list does. */
async function allEntries(
  db: Db,
  query: EntriesWanted & { formKey: string },
): Promise<FormEntry[]> {
  const repo = new FormEntryRepository(db)
  const out: FormEntry[] = []
  for (let skip = 0; ; skip += PAGE) {
    const page = await repo.list({ ...query, skip, take: PAGE })
    out.push(...page.items)
    if (page.items.length < PAGE) return out
  }
}

/** A form's entries as CSV: every one that matches, with no limit on how many. */
export async function formEntriesCsv(
  db: Db,
  form: EntryForm,
  query: EntriesWanted,
  options: { includeSensitive: boolean },
): Promise<EntriesCsvResult> {
  const fields = await keptFields(form, new FormEntryRepository(db))
  return entriesCsv(form, fields, await allEntries(db, { ...query, formKey: form.key }), options)
}

/** Which entries a deletion takes: by id, or by what fields hold on some forms. */
export type EntryTarget =
  | { ids: readonly string[] }
  | { forms: readonly EntryForm[]; where: ReadonlyArray<{ field: string; value: string }> }

export interface DeletedEntry {
  id: string
  form: string
  at: string
}

export class EntryTargetRefused extends Error {}

/** Entries looked for by an answer their reader may not see: what is found would say what it is. */
export class EntryAnswerWithheld extends Error {
  readonly field: string
  constructor(field: string) {
    super(`Finding entries by ${field} needs sensitive-data access.`)
    this.field = field
  }
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Whether every `where` holds for the entry: a field of that alias holding that value. */
export function entryMatches(
  entry: Pick<FormEntry, 'values'>,
  where: ReadonlyArray<{ field: string; value: string }>,
): boolean {
  return where.every(({ field, value }) =>
    entry.values.some(
      (v) => same(v.fieldAlias, field) && v.values.some((held) => same(held, value)),
    ),
  )
}

/** The files only these entries hold: none that a page, a media item or another entry has too. */
async function ownUploads(db: Db, entries: readonly FormEntry[]): Promise<string[]> {
  const ids = entries.map((entry) => entry.id)
  const named = entries.flatMap((entry) =>
    entry.values.flatMap(({ values }) => values.filter((value) => value.startsWith('/media/'))),
  )
  const owners = new MediaAccessRepository(db)
  const own: string[] = []
  for (const src of new Set(named))
    if (
      !(await new FormEntryRepository(db).heldByOthers(src, ids)) &&
      !(await owners.byUrl(src)) &&
      !(await owners.ownedElsewhere([src])) &&
      !(await new UserRepository(db).isPicture([src])) &&
      !(await owners.inAnyValue(src))
    )
      own.push(src)
  return own
}

/**
 * Deletes the entries a target names, or with `dryRun` only says which: their uploads, then their
 * answers and what was queued with them. Every deletion is one audit entry naming the forms, how
 * many and their ids, never what they held.
 */
export async function deleteFormEntries(
  db: Db,
  principal: Principal,
  target: EntryTarget,
  options: {
    dryRun?: boolean
    /** Whether the person may see sensitive answers, and so look for entries by them. */
    sensitive: boolean
    /** Where it came from, for the audit: the back office, the command line, a hosted site. */
    source: 'request' | 'cli'
    forwardedFor?: string | null
    /** Where their uploads are. */
    files: Pick<MediaFileStore, 'remove'>
  },
): Promise<{ deleted: DeletedEntry[] }> {
  const repo = new FormEntryRepository(db)
  const found: FormEntry[] = []
  if ('ids' in target) {
    for (const id of target.ids) {
      const entry = await repo.byId(id)
      if (!entry) throw new EntryTargetRefused(`There is no entry ${id}.`)
      found.push(entry)
    }
  } else {
    for (const form of target.forms)
      for (const entry of await allEntriesWithSpam(db, form.key)) {
        // Asked of every entry, so that being refused says nothing of what was looked for.
        const withheld = options.sensitive
          ? undefined
          : target.where.find(({ field }) =>
              entry.values.some((value) => same(field, value.fieldAlias) && heldBack(form, value)),
            )
        if (withheld) throw new EntryAnswerWithheld(withheld.field)
        if (entryMatches(entry, target.where)) found.push(entry)
      }
  }
  const deleted = found.map((entry) => ({
    id: entry.id,
    form: entry.formAlias,
    at: entry.createDate.toISOString(),
  }))
  if (options.dryRun || found.length === 0) return { deleted }
  // First, so that one that cannot be deleted leaves its entry there to delete again.
  for (const src of await ownUploads(db, found)) await options.files.remove(src)
  await db.transaction(async (tx) => {
    const inTx = new FormEntryRepository(tx)
    for (const entry of found) await inTx.remove(entry.id)
  })
  const forms = [...new Set(deleted.map((d) => d.form))]
  await recordAudit(db, {
    category: 'content',
    action: 'Deleted form entries',
    source: options.source,
    userKey: principal.id,
    userName: principal.name,
    entityType: 'FormEntry',
    entityName: forms.join(', '),
    ipAddress: null,
    forwardedFor: options.forwardedFor ?? null,
    detail: `${deleted.length} from ${forms.map((f) => `"${f}"`).join(', ')}: ${deleted.map((d) => d.id).join(', ')}`,
  })
  return { deleted }
}

/** Every entry of a form, spam too: a request to delete someone's data takes all of it. */
async function allEntriesWithSpam(db: Db, formKey: string): Promise<FormEntry[]> {
  const repo = new FormEntryRepository(db)
  const out: FormEntry[] = []
  for (let skip = 0; ; skip += PAGE) {
    const page = await repo.list({ formKey, includeSpam: true, skip, take: PAGE })
    out.push(...page.items)
    if (page.items.length < PAGE) return out
  }
}
