/**
 * Story 542: form entries as Approvals shows them, over this site's own database. The back
 * office answers them under `{pluginPath}/api/form-entries`, and the remote protocol under
 * `form-entries-held`, for a site that keeps its entries here: the forms with their counts,
 * the entries waiting for review, a form's entries and its CSV, one entry, its state, its
 * deletion and the files sent with it. docs/forms.md, "Entries".
 */
import type { Principal } from '@crombolo/api-management/domain'
import type { SchemaForm } from '@crombolo/core'
import {
  type Db,
  type FormEntry,
  FormEntryRepository,
  type FormEntryState,
  FormHandlerRepository,
} from '@crombolo/data'
import { recordAudit } from './adapters/audit.ts'
import type { EntryDecisions } from './entry-decisions.ts'
import {
  type EntryForm,
  type EntryForms,
  entryColumns,
  entryFormKey,
  heldBack,
  reviewedForms,
  type ShownAnswer,
  saysOf,
  searchFor,
  shownAnswers,
} from './entry-forms.ts'
import { entryPages, entryPlace, NO_PAGE } from './entry-pages.ts'
import { deleteFormEntries, formEntriesCsv } from './form-entries-api.ts'
import { parseEntryState } from './forms.ts'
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
  /** The forms its entries may be of, in their own words (story 744). */
  entryForms(): Promise<EntryForms>
  /** The site's forms of the forms designer's, whose approve handlers an approval runs. */
  forms(): readonly SchemaForm[]
  /** A Library form's recipients as they are now (story 239), for an approve handler. */
  libraryRecipients(libraryKey: string): Promise<readonly string[] | undefined>
  /** A file the media store holds, by the address an entry keeps; undefined when it has none. */
  mediaFile(request: Request, src: string): Promise<Response | undefined>
  /** What a decision runs for an entry of a type (story 745). */
  decisions?: EntryDecisions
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

/** What trying a failed decision again came to. */
export type Retried = 'queued' | 'not-failed' | 'missing'

/** Said where there is nothing to try again. */
export const NOT_FAILED = 'Nothing has failed for this entry.'

const PAGE = 1000
const NO_STORE = { 'cache-control': 'no-store' }

const said = (status: number, message: string) =>
  Response.json({ message }, { status, headers: NO_STORE })

/**
 * Entries of every form, or one, newest first: those waiting for review (`you`), those decided
 * (`done`), or every one, a form's that nobody reviews among them. Without `sensitive`, a
 * search matches only what its reader is shown.
 */
export async function entriesShown(
  db: Db,
  forms: EntryForms,
  asked: EntryFilters,
  sensitive: boolean,
  skip: number,
  take: number,
): Promise<{ total: number; items: FormEntry[] }> {
  const entries = new FormEntryRepository(db)
  const within =
    asked.show === 'you'
      ? (await reviewedForms(forms, entries))
          .map((form) => form.key)
          .filter((key) => !asked.form || key === asked.form)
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
  return entries.list({
    ...(within ? { formKey: within } : {}),
    ...(state ? { state } : {}),
    ...(asked.language ? { culture: asked.language } : {}),
    ...(asked.library ? { libraryKey: asked.library === 'none' ? null : asked.library } : {}),
    ...(asked.sentFrom ? { pageKey: asked.sentFrom === NO_PAGE ? null : asked.sentFrom } : {}),
    ...(asked.search ? await searchFor(forms, entries, asked.search, sensitive) : {}),
    includeSpam: asked.includeSpam,
    skip,
    take,
  })
}

/** What a decision that failed says of itself: the reason only to someone who may review. */
export interface EntryFailed {
  reason?: string
}

/**
 * An entry in full, as one opened is read: its form's name, and its answers in the form's order
 * and words, those its reader may not see withheld. A list is given none that is sensitive,
 * whoever reads it. Pure.
 */
export function shownEntry(
  entry: FormEntry,
  form: EntryForm,
  sensitive: boolean,
  failed?: EntryFailed,
): Omit<FormEntry, 'values' | 'ipHash'> & {
  formName: string
  reviewed: boolean
  /** What was to happen once it was decided has not, and is not being tried any more. */
  failed?: EntryFailed
  values: ShownAnswer[]
} {
  const { ipHash: _hash, ...rest } = entry
  return {
    ...rest,
    formName: form.name,
    reviewed: form.reviewed,
    ...(failed ? { failed } : {}),
    values: shownAnswers(form, entry, sensitive),
  }
}

/** Entries as every list has them, with the start of what each says, and never why one failed. */
export async function listedEntries(
  shown: readonly FormEntry[],
  forms: EntryForms,
  decisions: EntryDecisions | undefined,
) {
  const failures = await decisions?.failures(shown)
  return shown.map((entry) => {
    const form = forms.of(entry)
    return {
      ...shownEntry(entry, form, false, failures?.has(entry.id) ? {} : undefined),
      says: saysOf(entry, form),
    }
  })
}

/** An entry in full, for someone with `access`. */
export async function openedEntry(
  entry: FormEntry,
  form: EntryForm,
  access: EntryAccess,
  decisions: EntryDecisions | undefined,
) {
  const reason = (await decisions?.failures([entry]))?.get(entry.id)
  const failed = reason === undefined ? undefined : access.manage ? { reason } : {}
  return shownEntry(entry, form, access.sensitive, failed)
}

/** A whole number from the query, within bounds, or the default. Pure. */
const number = (value: string | null, fallback: number, max = Number.MAX_SAFE_INTEGER) => {
  const n = Number(value)
  return value !== null && Number.isInteger(n) && n >= 0 ? Math.min(n, max) : fallback
}

export function createFormEntryRoutes(options: FormEntryRoutesOptions) {
  const { db } = options
  const entries = () => new FormEntryRepository(db)
  const reviewedIn = (forms: EntryForms) => reviewedForms(forms, entries())

  /** Every submitted entry of the forms that are reviewed, newest first. */
  async function waiting(known: EntryForms): Promise<FormEntry[]> {
    const out: FormEntry[] = []
    for (const form of await reviewedIn(known))
      for (let skip = 0; ; skip += PAGE) {
        const page = await entries().list({
          formKey: form.key,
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
    const known = await options.entryForms()
    const held = new Map((await repo.forms()).map((left) => [left.formKey, left]))
    const waits = async (form: EntryForm) =>
      form.reviewed
        ? (await repo.list({ formKey: form.key, state: 'submitted', take: 1 })).total
        : 0
    const forms = []
    for (const form of known.all) {
      held.delete(form.key)
      forms.push({
        key: form.key,
        alias: form.alias,
        name: form.name,
        reviewed: form.reviewed,
        entries: await repo.count(form.key),
        toReview: await waits(form),
      })
    }
    // Those no form sent, under their type's name or their own, and a form deleted since, under
    // the last it had.
    for (const left of held.values()) {
      const form = known.of(left)
      forms.push({
        key: form.key,
        alias: form.alias,
        name: form.name,
        reviewed: form.reviewed,
        entries: left.total,
        toReview: await waits(form),
        ...(form.fields ? {} : { deleted: true }),
      })
    }
    return Response.json(
      { forms, toReview: forms.reduce((n, form) => n + form.toReview, 0) },
      { headers: NO_STORE },
    )
  }

  async function review(url: URL): Promise<Response> {
    const known = await options.entryForms()
    const all = await waiting(known)
    const skip = number(url.searchParams.get('skip'), 0)
    const take = number(url.searchParams.get('take'), 50, 500) || 50
    return Response.json(
      {
        total: all.length,
        items: await listedEntries(all.slice(skip, skip + take), known, options.decisions),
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
    const known = await options.entryForms()
    const page = await entries().list({
      formKey: key,
      ...(library ? { libraryKey: library === 'none' ? null : library } : {}),
      state: parseEntryState(query.get('state')),
      culture: query.get('language') || undefined,
      from: since ? new Date(since) : undefined,
      to: until ? new Date(until) : undefined,
      ...(search ? await searchFor(known, entries(), search, access.sensitive) : {}),
      includeSpam: query.get('includeSpam') === 'true',
      skip: number(query.get('skip'), 0),
      take: number(query.get('take'), 100, 1000) || 100,
    })
    return Response.json(
      {
        total: page.total,
        languages: await entries().languages(key),
        items: await listedEntries(page.items, known, options.decisions),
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
    const known = await options.entryForms()
    const { sensitive } = access
    const page = await entriesShown(db, known, asked, sensitive, skip, take)
    const all = await entriesShown(db, known, { show: asked.show }, sensitive, 0, 1)
    return Response.json(
      {
        total: page.total,
        count: all.total,
        languages: asked.form ? await entries().languages(asked.form) : [],
        pages: asked.form ? await entryPages(db, asked.form) : [],
        ...(asked.form ? { columns: await columnsOf(known, asked.form, page.items) } : {}),
        items: await listedEntries(page.items, known, options.decisions),
      },
      { headers: NO_STORE },
    )
  }

  /** The columns of one form's entries, for those on a page of them. */
  const columnsOf = (known: EntryForms, key: string, shown: readonly FormEntry[]) =>
    entryColumns(known.of(shown[0] ?? { formKey: key, formAlias: key }), entries(), shown)

  async function csv(key: string, access: EntryAccess): Promise<Response> {
    const left = (await entries().forms()).find((held) => held.formKey === key)
    const form = (await options.entryForms()).of(left ?? { formKey: key, formAlias: key })
    if (!form.fields) return said(404, 'There is no such form.')
    const result = await formEntriesCsv(db, form, {}, { includeSensitive: access.sensitive })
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
    const form = options.forms().find((one) => entryFormKey(one) === entry.formKey)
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
          ...(value.sensitive === undefined ? {} : { sensitive: value.sensitive }),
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
    const { decisions } = options
    const { updated, queued } = await db.transaction(async (tx) => {
      const done = await new FormEntryRepository(tx).decide(id, next)
      return {
        updated: done?.entry,
        queued: done?.changed === true && (await decisions?.queue(tx, done.entry, principal.name)),
      }
    })
    if (!updated) return undefined
    if (queued) decisions?.wake()
    if (next === 'approved') await approved(updated)
    const action = {
      approved: 'Approved form entry',
      rejected: 'Rejected form entry',
      submitted: 'Reopened form entry',
    }[next]
    await audited(request, principal, updated, action)
    return updated
  }

  const audited = async (
    request: Request,
    principal: Principal,
    entry: FormEntry,
    action: string,
  ) =>
    recordAudit(db, {
      category: 'content',
      action,
      source: 'request',
      userKey: principal.id,
      userName: principal.name,
      entityType: 'FormEntry',
      entityKey: entry.id,
      entityName: (await options.entryForms()).of(entry).name,
      forwardedFor: request.headers.get('x-forwarded-for'),
    })

  /** Has what a decision ran, and failed, tried again, audited. */
  async function retry(request: Request, principal: Principal, id: string): Promise<Retried> {
    const entry = await entries().byId(id)
    if (!entry) return 'missing'
    if (!(await options.decisions?.retry(entry))) return 'not-failed'
    await audited(request, principal, entry, 'Tried form entry again')
    return 'queued'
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
    const form = (await options.entryForms()).of(entry)
    const sent = entry.values.some(
      (value) =>
        value.values.includes(src) &&
        form.fields?.some(
          (field) =>
            field.shows === 'file' && field.alias.toLowerCase() === value.fieldAlias.toLowerCase(),
        ) &&
        (access.sensitive || !heldBack(form, value)),
    )
    if (!sent || !src.startsWith('/')) return said(404, 'This entry has no such file.')
    return (await options.mediaFile(request, src)) ?? said(404, 'This entry has no such file.')
  }

  const readOnly = () => said(405, 'Read only.')
  const reading = (request: Request) => request.method === 'GET'

  const routes = routeTable<EntriesContext>([
    any('', 'allowed', ({ request }) => (reading(request) ? overview() : readOnly())),
    any('review', 'allowed', ({ request, url }) => (reading(request) ? review(url) : readOnly())),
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
    any('entries/:id/retry', 'allowed', async ({ request, principal, access }, { id }) => {
      if (request.method !== 'POST') return said(405, 'Post to try again.')
      if (!access.manage) return said(403, 'This user may not review form entries.')
      const done = await retry(request, principal, id as string)
      if (done === 'missing') return said(404, 'There is no such entry.')
      if (done === 'not-failed') return said(409, NOT_FAILED)
      return Response.json({ id }, { headers: NO_STORE })
    }),
    any('entries/:id', 'allowed', async ({ request, principal, access }, { id }) => {
      const entry = await entries().byId(id as string)
      if (!entry) return said(404, 'There is no such entry.')
      if (reading(request))
        return Response.json(
          {
            ...(await openedEntry(
              entry,
              (await options.entryForms()).of(entry),
              access,
              options.decisions,
            )),
            sentFrom: await entryPlace(db, entry),
          },
          { headers: NO_STORE },
        )
      if (request.method === 'DELETE') {
        if (!access.manage) return said(403, 'This user may not delete form entries.')
        await deleteFormEntries(
          db,
          principal,
          { ids: [entry.id] },
          {
            sensitive: access.sensitive,
            source: 'request',
            forwardedFor: request.headers.get('x-forwarded-for'),
          },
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
    retry,
    routes,
    /** How many submitted entries of reviewed forms wait (story 547). */
    async toReview(): Promise<number> {
      const repo = entries()
      let total = 0
      for (const form of await reviewedIn(await options.entryForms()))
        total += (await repo.list({ formKey: form.key, state: 'submitted', take: 1 })).total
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
