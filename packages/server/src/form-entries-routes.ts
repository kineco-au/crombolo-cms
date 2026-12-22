/**
 * Story 542: form entries as Approvals shows them, over this site's own database. The back
 * office answers them under `{pluginPath}/api/form-entries`, and the remote protocol under
 * `form-entries-held`, for a site that keeps its entries here: the forms with their counts,
 * the entries waiting for review, a form's entries and its CSV, one entry, its state, its
 * deletion and the files sent with it. docs/forms.md, "Entries".
 */
import type { Principal } from '@crombolo/api-management/domain'
import { allFormFields, type FormTypes, type SchemaForm } from '@crombolo/core'
import {
  type Db,
  type FormEntry,
  FormEntryRepository,
  type FormEntryState,
  FormHandlerRepository,
} from '@crombolo/data'
import { recordAudit } from './adapters/audit.ts'
import { deleteFormEntries, formEntriesCsv } from './form-entries-api.ts'
import { formsByKey, openFields, parseEntryState, redactSensitive, searchFor } from './forms.ts'
import { type EntryFilters, entryFiltersOf } from './inbox-query.ts'
import { any, type Gate, routeTable } from './route-table.ts'

/** What a person may do with entries: read them, review them, see the sensitive values. */
export interface EntryAccess {
  read: boolean
  manage: boolean
  sensitive: boolean
}

export interface FormEntryRoutesOptions {
  db: Db
  /** The site's forms, as the renderer reads them. */
  forms(): readonly SchemaForm[]
  /** A form with its dictionary words resolved, as the CSV names its columns. */
  resolve(form: SchemaForm): Promise<SchemaForm>
  types(): FormTypes
  /** A Library form's recipients as they are now (story 239), for an approve handler. */
  libraryRecipients(libraryKey: string): Promise<readonly string[] | undefined>
  /** A file the media store holds, by the address an entry keeps; undefined when it has none. */
  mediaFile(request: Request, src: string): Promise<Response | undefined>
  /** Told after an entry is approved, with its form's approve handlers queued. */
  onApproved?(entry: FormEntry): void
  /** Asked before a route that may write runs (story 543). */
  gate?: Gate
}

/** What an entries route is handed: the request, who made it and what they may do. */
interface EntriesContext {
  request: Request
  url: URL
  principal: Principal
  access: EntryAccess
}

const PAGE = 1000
const NO_STORE = { 'cache-control': 'no-store' }

const said = (status: number, message: string) =>
  Response.json({ message }, { status, headers: NO_STORE })

/** Whether a form waits for someone to approve its entries before its handlers run. */
export const reviewed = (form: SchemaForm | undefined) => form?.requiresApproval === true

/**
 * Entries of every form, or one, newest first: those waiting for review (`you`), those decided
 * (`done`), or every one, a form's that nobody reviews among them. Without `sensitive`, a
 * search matches only what its reader is shown.
 */
export function entriesShown(
  db: Db,
  forms: readonly SchemaForm[],
  asked: EntryFilters,
  sensitive: boolean,
  skip: number,
  take: number,
): Promise<{ total: number; items: FormEntry[] }> {
  const toReview = forms.filter(reviewed).map((form) => form.key ?? form.alias)
  const within =
    asked.show === 'you'
      ? toReview.filter((key) => !asked.form || key === asked.form)
      : asked.form
        ? [asked.form]
        : undefined
  const decided: FormEntryState[] = ['approved', 'rejected']
  const states: Record<EntryFilters['show'], FormEntryState[] | undefined> = {
    you: ['submitted'],
    done: decided,
    everything: undefined,
  }
  const state = asked.state
    ? (states[asked.show] ?? [asked.state]).filter((each) => each === asked.state)
    : states[asked.show]
  return new FormEntryRepository(db).list({
    ...(within ? { formKey: within } : {}),
    ...(state ? { state } : {}),
    ...(asked.language ? { culture: asked.language } : {}),
    ...(asked.library ? { libraryKey: asked.library === 'none' ? null : asked.library } : {}),
    ...(asked.search ? searchFor(forms, asked.search, sensitive) : {}),
    includeSpam: asked.includeSpam,
    skip,
    take,
  })
}

const SAYS = 120

/** The start of an entry's answers on one line, the sensitive ones and files left out. Pure. */
export function saysOf(entry: FormEntry, form: SchemaForm | undefined, sensitive: boolean): string {
  // A form deleted since says nothing here, whoever asks.
  if (!form) return ''
  const line = shownEntry(entry, form, sensitive)
    .values.filter((value) => !value.redacted && !value.file)
    .map((value) => (value.labels ?? value.values).join(', ').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' · ')
  return line.length > SAYS ? `${line.slice(0, SAYS - 1)}…` : line
}

/** The entry as the lists show it: what its reader may not see withheld, its files marked. Pure. */
export function shownEntry(
  entry: FormEntry,
  form: SchemaForm | undefined,
  sensitive: boolean,
): Omit<FormEntry, 'values' | 'ipHash'> & {
  formName: string
  values: Array<ReturnType<typeof redactSensitive>[number] & { file?: true }>
} {
  const files = new Set(
    (form ? allFormFields(form) : [])
      .filter((field) => field.type === 'fileUpload')
      .map((field) => field.alias),
  )
  const { ipHash: _hash, ...rest } = entry
  return {
    ...rest,
    formName: form?.name ?? entry.formAlias,
    values: redactSensitive(entry, form, sensitive).map((value) =>
      files.has(value.fieldAlias) && !value.redacted ? { ...value, file: true as const } : value,
    ),
  }
}

/** A whole number from the query, within bounds, or the default. Pure. */
const number = (value: string | null, fallback: number, max = Number.MAX_SAFE_INTEGER) => {
  const n = Number(value)
  return value !== null && Number.isInteger(n) && n >= 0 ? Math.min(n, max) : fallback
}

export function createFormEntryRoutes(options: FormEntryRoutesOptions) {
  const { db } = options
  const entries = () => new FormEntryRepository(db)
  const byKey = () => formsByKey(options.forms())

  /** Every submitted entry of the forms that are reviewed, newest first. */
  async function waiting(): Promise<FormEntry[]> {
    const out: FormEntry[] = []
    for (const form of options.forms().filter(reviewed))
      for (let skip = 0; ; skip += PAGE) {
        const page = await entries().list({
          formKey: form.key ?? form.alias,
          state: 'submitted',
          skip,
          take: PAGE,
        })
        out.push(...page.items)
        if (page.items.length < PAGE) break
      }
    return out.sort((a, b) => b.createDate.getTime() - a.createDate.getTime())
  }

  async function overview(): Promise<Response> {
    const repo = entries()
    const known = byKey()
    const forms = []
    for (const form of options.forms()) {
      const key = form.key ?? form.alias
      forms.push({
        key,
        alias: form.alias,
        name: form.name,
        reviewed: reviewed(form),
        entries: await repo.count(key),
        toReview: reviewed(form)
          ? (await repo.list({ formKey: key, state: 'submitted', take: 1 })).total
          : 0,
      })
    }
    // A form deleted since keeps its entries, under the name it last had.
    for (const left of await repo.forms())
      if (!known.has(left.formKey))
        forms.push({
          key: left.formKey,
          alias: left.formAlias,
          name: left.formAlias,
          reviewed: false,
          entries: left.total,
          toReview: 0,
        })
    return Response.json(
      { forms, toReview: forms.reduce((n, form) => n + form.toReview, 0) },
      { headers: NO_STORE },
    )
  }

  async function review(url: URL, access: EntryAccess): Promise<Response> {
    const all = await waiting()
    const skip = number(url.searchParams.get('skip'), 0)
    const take = number(url.searchParams.get('take'), 50, 500) || 50
    const known = byKey()
    return Response.json(
      {
        total: all.length,
        items: all
          .slice(skip, skip + take)
          .map((entry) => shownEntry(entry, known.get(entry.formKey), access.sensitive)),
      },
      { headers: NO_STORE },
    )
  }

  async function list(url: URL, key: string, access: EntryAccess): Promise<Response> {
    const query = url.searchParams
    const since = query.get('from')
    const until = query.get('to')
    const library = query.get('library')
    const search = query.get('search')
    const form = byKey().get(key)
    const page = await entries().list({
      formKey: key,
      ...(library ? { libraryKey: library === 'none' ? null : library } : {}),
      state: parseEntryState(query.get('state')),
      culture: query.get('language') || undefined,
      from: since ? new Date(since) : undefined,
      to: until ? new Date(until) : undefined,
      ...(search ? searchFor(form ? [form] : [], search, access.sensitive) : {}),
      includeSpam: query.get('includeSpam') === 'true',
      skip: number(query.get('skip'), 0),
      take: number(query.get('take'), 100, 1000) || 100,
    })
    return Response.json(
      {
        total: page.total,
        languages: await entries().languages(key),
        items: page.items.map((entry) => shownEntry(entry, form, access.sensitive)),
      },
      { headers: NO_STORE },
    )
  }

  /** Every form's entries as the Inbox narrows them (story 632), and how many unnarrowed. */
  async function held(url: URL, access: EntryAccess): Promise<Response> {
    const asked = entryFiltersOf(url.searchParams)
    if (!asked) return said(400, 'There is no such choice of entries.')
    const skip = number(url.searchParams.get('skip'), 0)
    const take = number(url.searchParams.get('take'), 25, 100) || 25
    const known = byKey()
    const { sensitive } = access
    const page = await entriesShown(db, options.forms(), asked, sensitive, skip, take)
    const all = await entriesShown(db, options.forms(), { show: asked.show }, sensitive, 0, 1)
    return Response.json(
      {
        total: page.total,
        count: all.total,
        languages: asked.form ? await entries().languages(asked.form) : [],
        items: page.items.map((entry) => ({
          ...shownEntry(entry, known.get(entry.formKey), sensitive),
          says: saysOf(entry, known.get(entry.formKey), sensitive),
        })),
      },
      { headers: NO_STORE },
    )
  }

  async function csv(key: string, access: EntryAccess): Promise<Response> {
    const form = byKey().get(key)
    if (!form) return said(404, 'There is no such form.')
    const result = await formEntriesCsv(
      db,
      await options.resolve(form),
      { formKey: key },
      { includeSensitive: access.sensitive, types: options.types() },
    )
    if (!result.ok)
      return new Response(result.reason, {
        status: 403,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      })
    return new Response(result.csv, {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="${result.fileName}"`,
        ...NO_STORE,
      },
    })
  }

  /** Approving runs the form's approve handlers, from the values the entry holds now. */
  async function approved(entry: FormEntry) {
    const form = byKey().get(entry.formKey)
    const onApprove = form?.handlers.filter((handler) => handler.on === 'approve') ?? []
    if (onApprove.length === 0) return
    const recipients = entry.libraryKey
      ? await options.libraryRecipients(entry.libraryKey)
      : undefined
    await new FormHandlerRepository(db).enqueue(
      onApprove.map((handler) => ({
        formKey: entry.formKey,
        formAlias: entry.formAlias,
        handlerName: handler.name,
        handlerType: handler.type,
        runOn: handler.on,
        entryId: entry.id,
        payload: entry.values.map((value) => ({
          fieldAlias: value.fieldAlias,
          values: value.values,
        })),
        ...(recipients ? { recipients: [...recipients] } : {}),
      })),
    )
  }

  async function setState(request: Request, principal: Principal, id: string): Promise<Response> {
    const body = (await request.json().catch(() => ({}))) as { state?: unknown }
    const next = parseEntryState(typeof body.state === 'string' ? body.state : null)
    if (!next) return said(400, 'Say approved, rejected or submitted.')
    const updated = await decide(request, principal, id, next)
    if (!updated) return said(404, 'There is no such entry.')
    return Response.json({ id: updated.id, state: updated.state }, { headers: NO_STORE })
  }

  /** An entry approved, rejected or reopened, audited; undefined when there is no such entry. */
  async function decide(
    request: Request,
    principal: Principal,
    id: string,
    next: NonNullable<ReturnType<typeof parseEntryState>>,
  ): Promise<FormEntry | undefined> {
    const updated = await entries().setState(id, next)
    if (!updated) return undefined
    if (next === 'approved') {
      await approved(updated)
      options.onApproved?.(updated)
    }
    await recordAudit(db, {
      category: 'content',
      action:
        next === 'approved'
          ? 'Approved form entry'
          : next === 'rejected'
            ? 'Rejected form entry'
            : 'Reopened form entry',
      source: 'request',
      userKey: principal.id,
      userName: principal.name,
      entityType: 'FormEntry',
      entityKey: updated.id,
      entityName: byKey().get(updated.formKey)?.name ?? updated.formAlias,
      forwardedFor: request.headers.get('x-forwarded-for'),
    })
    return updated
  }

  async function file(
    request: Request,
    url: URL,
    entry: FormEntry,
    access: EntryAccess,
  ): Promise<Response> {
    const src = url.searchParams.get('src') ?? ''
    // Only a file this entry was sent with: never any other address the store holds. One its
    // reader may not see is answered as one that is not there.
    const form = byKey().get(entry.formKey)
    const shown = openFields(form)
    const fileFields = new Set(
      (form ? allFormFields(form) : [])
        .filter((f) => f.type === 'fileUpload')
        .filter((f) => access.sensitive || shown.has(f.alias.toLowerCase()))
        .map((f) => f.alias),
    )
    const sent = entry.values.some(
      (value) => fileFields.has(value.fieldAlias) && value.values.includes(src),
    )
    if (!sent || !src.startsWith('/')) return said(404, 'This entry has no such file.')
    return (await options.mediaFile(request, src)) ?? said(404, 'This entry has no such file.')
  }

  const readOnly = () => said(405, 'Read only.')
  const reading = (request: Request) => request.method === 'GET'

  const routes = routeTable<EntriesContext>([
    any('', 'allowed', ({ request }) => (reading(request) ? overview() : readOnly())),
    any('review', 'allowed', ({ request, url, access }) =>
      reading(request) ? review(url, access) : readOnly(),
    ),
    any('forms/:form', 'allowed', ({ request, url, access }, { form }) =>
      reading(request) ? list(url, form as string, access) : readOnly(),
    ),
    any('forms/:form/:part', 'allowed', ({ request, access }, { form, part }) => {
      if (!reading(request)) return readOnly()
      return part === 'csv' ? csv(form as string, access) : undefined
    }),
    any('entries', 'allowed', ({ request, url, access }) =>
      reading(request) ? held(url, access) : readOnly(),
    ),
    any('entries/:id/state', 'allowed', ({ request, principal, access }, { id }) => {
      if (request.method !== 'POST') return said(405, 'Post the state.')
      if (!access.manage) return said(403, 'This user may not review form entries.')
      return setState(request, principal, id as string)
    }),
    any('entries/:id', 'allowed', async ({ request, principal, access }, { id }) => {
      const entry = await entries().byId(id as string)
      if (!entry) return said(404, 'There is no such entry.')
      if (reading(request))
        return Response.json(shownEntry(entry, byKey().get(entry.formKey), access.sensitive), {
          headers: NO_STORE,
        })
      if (request.method === 'DELETE') {
        if (!access.manage) return said(403, 'This user may not delete form entries.')
        await deleteFormEntries(
          db,
          principal,
          { ids: [entry.id] },
          { source: 'request', forwardedFor: request.headers.get('x-forwarded-for') },
        )
        return Response.json({ deleted: entry.id }, { headers: NO_STORE })
      }
      return said(405, 'Read or delete.')
    }),
    any('entries/:id/:part', 'allowed', async ({ request, url, access }, { id, part }) => {
      const entry = await entries().byId(id as string)
      if (!entry) return said(404, 'There is no such entry.')
      if (part !== 'file') return undefined
      return reading(request) ? file(request, url, entry, access) : readOnly()
    }),
  ])

  return {
    decide,
    routes,
    /** How many submitted entries of reviewed forms wait (story 547). */
    async toReview(): Promise<number> {
      const repo = entries()
      let total = 0
      for (const form of options.forms().filter(reviewed))
        total += (await repo.list({ formKey: form.key ?? form.alias, state: 'submitted', take: 1 }))
          .total
      return total
    },
    /**
     * Answers `rest`, the path below the entries' address, for a person with `access`; or
     * undefined when it names none of these routes. `gate` stands in for the options' own.
     */
    handle(
      request: Request,
      url: URL,
      principal: Principal,
      access: EntryAccess,
      rest: string,
      gate: Gate | undefined = options.gate,
    ): Promise<Response | undefined> {
      if (!access.read) return Promise.resolve(said(403, 'This user may not read form entries.'))
      return routes.handle(request, rest, { request, url, principal, access }, gate)
    },
  }
}
