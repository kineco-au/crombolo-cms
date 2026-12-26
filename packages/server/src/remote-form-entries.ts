/**
 * The remote protocol's routes for form entries (story 243): the forms and how many entries
 * each holds, entries listed and as CSV, one in full, and entries deleted by id or by what a
 * field holds, as the Inbox does, under the same form permissions. The command line
 * runs these routes on a hosted site and, in process, on a local one.
 */

import type { Principal } from '@crombolo/api-management/domain'
import type { TakenFormName } from '@crombolo/core'
import { type Db, FormEntryRepository, libraryFormsOfEntries } from '@crombolo/data'
import type { EntryAsked } from '@crombolo/render'
import { recordAudit } from './adapters/audit.ts'
import { parseEntryState } from './entries-csv.ts'
import type { EntryDecisions } from './entry-decisions.ts'
import { type EntryForm, type EntryForms, formsWithEntries, searchFor } from './entry-forms.ts'
import { entryPageNamed, entryPlace } from './entry-pages.ts'
import {
  deleteFormEntries,
  EntryAnswerWithheld,
  EntryTargetRefused,
  entryAccess,
  formEntriesCsv,
} from './form-entries-api.ts'
import {
  type EntryAccess,
  listedEntries,
  NOT_FAILED,
  openedEntry,
  type Retried,
} from './form-entries-routes.ts'
import type { MediaFileStore } from './media-files.ts'
import type { RemoteContext } from './remote-context.ts'
import { any, type Gate, read, routeTable } from './route-table.ts'
import { withSiteWrites } from './site-content.ts'
import type { StoreEntry } from './site-entries.ts'

interface Problem {
  code: string
  title: string
  detail?: string
  /** What is wrong with each field, where an entry is refused. */
  errors?: readonly { field: string; message: string }[]
}

export interface FormEntryRouteOptions {
  db: Db
  /** The forms its entries may be of, in their own words (story 744). */
  entryForms(): Promise<EntryForms>
  problem(status: number, body: Problem): Response
  /** Where the uploads of an entry are, which are deleted with it. */
  files: Pick<MediaFileStore, 'remove'>
  /** A refusal when the site's remote access level takes no changes to content. */
  levelRefusal(): Response | undefined
  /** Approves, rejects or reopens an entry, as the back office does (story 542). */
  decide?(
    request: Request,
    principal: Principal,
    id: string,
    state: 'approved' | 'rejected' | 'submitted',
  ): Promise<{ id: string; state: string } | undefined>
  /** Tries again what failed once an entry was decided (story 745). */
  retry?(request: Request, principal: Principal, id: string): Promise<Retried>
  /** What a decision runs, for what has failed. */
  decisions?: EntryDecisions
  /** Keeps an entry, as `site().entries.store` does (story 743). */
  store?: StoreEntry
  /** A language of the site's, as the site spells it; undefined for one it has not. */
  knownLanguage?(culture: string): Promise<string | undefined>
  /** Asked before a route that may write runs (story 543). */
  gate?: Gate
}

/** The capability a site offers these routes under. */
export const FORM_ENTRIES = 'form-entries'

/** Story 542: entries approved and rejected from the command line. */
export const FORM_ENTRY_DECISIONS = 'form-entry-decisions'

/** Story 743: an entry added from the command line. */
export const FORM_ENTRY_ADD = 'form-entry-add'

/** Story 745: what failed once an entry was decided, tried again from the command line. */
export const FORM_ENTRY_RETRIES = 'form-entry-retries'

/** Story 744: entries listed whichever form they are of, and one read in full. */
export const FORM_ENTRY_READS = 'form-entry-reads'

const VIA = 'crombolo entries add'
const REFUSED = { 400: 'bad-request', 403: 'forbidden', 404: 'not-found', 422: 'invalid' } as const

const isText = (value: unknown): value is string => typeof value === 'string'

/** An answer as it is sent: a field's name with its text, or with a file's bytes in base64. */
function answersIn(value: unknown): EntryAsked['answers'] | undefined {
  if (!Array.isArray(value)) return undefined
  const answers: EntryAsked['answers'] = []
  for (const item of value) {
    const [field, answer] = Array.isArray(item) ? (item as unknown[]) : []
    if (!isText(field) || field === '') return undefined
    if (isText(answer)) answers.push([field, answer])
    else {
      const { name, type, data } = (answer ?? {}) as Record<string, unknown>
      if (!isText(name) || !isText(data)) return undefined
      answers.push([field, { 'crombolo:file': { name, type: isText(type) ? type : '', data } }])
    }
  }
  return answers
}

const dateParam = (value: string | null): Date | undefined | 'bad' => {
  if (value === null || value === '') return undefined
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'bad' : date
}

export function createFormEntryRoutes(options: FormEntryRouteOptions) {
  const { db, problem } = options
  const noForm = () => problem(404, { code: 'not-found', title: 'There is no such form' })
  const forbidden = (what: string) =>
    problem(403, { code: 'forbidden', title: `You may not ${what} here` })
  /** Story 854: changing entries needs their sensitive answers seen. */
  const mayNotChange = (does: string) =>
    forbidden(`${does} form entries without seeing sensitive answers`)

  const repo = () => new FormEntryRepository(db)

  /**
   * A form by its alias or key, else by the name its entries are listed under where one form
   * alone has it: those there are first, then one that has entries.
   */
  async function formNamed(known: EntryForms, named: string): Promise<EntryForm | undefined> {
    const called = (form: EntryForm) => form.alias === named || form.key === named
    const there = known.all.find(called)
    if (there) return there
    const all = await formsWithEntries(known, repo())
    const byName = all.filter((form) => form.name.toLowerCase() === named.trim().toLowerCase())
    return all.find(called) ?? (byName.length === 1 ? byName[0] : undefined)
  }

  /** A Library form by its key or name, `none` for entries that came through none. */
  async function libraryNamed(named: string | null): Promise<string | null | undefined | 'bad'> {
    if (named === null || named === '') return undefined
    if (named === 'none') return null
    const found = (await libraryFormsOfEntries(db)).find(
      (item) => item.key === named || item.name.toLowerCase() === named.toLowerCase(),
    )
    return found ? found.key : 'bad'
  }

  async function listForms(): Promise<Response> {
    const entries = repo()
    const library = await libraryFormsOfEntries(db)
    const items = []
    for (const form of await formsWithEntries(await options.entryForms(), entries))
      items.push({
        alias: form.alias,
        name: form.name,
        key: form.key,
        entries: await entries.count(form.key),
        libraryForms: library
          .filter((item) => item.formKey === form.key)
          .map((item) => ({ key: item.key, name: item.name })),
        ...(form.fields ? {} : { deleted: true }),
      })
    return Response.json({ items })
  }

  async function filters(url: URL, principal: Principal) {
    const library = await libraryNamed(url.searchParams.get('library'))
    const from = url.searchParams.get('sentFrom')
    const pageKey = from ? await entryPageNamed(db, from, principal) : undefined
    const since = dateParam(url.searchParams.get('since'))
    const until = dateParam(url.searchParams.get('until'))
    if (library === 'bad')
      return problem(404, { code: 'not-found', title: 'There is no such Library form' })
    if (pageKey && typeof pageKey === 'object')
      return problem(404, { code: 'not-found', title: pageKey.why })
    if (since === 'bad' || until === 'bad')
      return problem(400, { code: 'bad-query', title: 'since and until are dates' })
    return {
      ...(library !== undefined ? { libraryKey: library } : {}),
      ...(pageKey !== undefined ? { pageKey } : {}),
      ...(since ? { from: since } : {}),
      ...(until ? { to: until } : {}),
    }
  }

  /** The entries of one form, or of every form, as `filters` and the query narrow them. */
  async function list(
    url: URL,
    principal: Principal,
    known: EntryForms,
    form: EntryForm | undefined,
    sensitive: boolean,
  ): Promise<Response> {
    const query = url.searchParams
    const found = await filters(url, principal)
    if (found instanceof Response) return found
    const skip = Number(query.get('skip') ?? 0)
    const take = Number(query.get('take') ?? 100)
    if (!Number.isInteger(skip) || skip < 0 || !Number.isInteger(take) || take < 1 || take > 1000)
      return problem(400, {
        code: 'bad-query',
        title: 'skip and take are whole numbers, take 1–1000',
      })
    const search = query.get('search')?.trim()
    const page = await repo().list({
      ...(form ? { formKey: form.key } : {}),
      ...found,
      state: parseEntryState(query.get('state')),
      culture: query.get('language') || undefined,
      ...(search ? await searchFor(known, repo(), search, sensitive) : {}),
      includeSpam: query.get('includeSpam') === 'true',
      skip,
      take,
    })
    return Response.json({
      ...(form ? { form: { alias: form.alias, name: form.name, key: form.key } } : {}),
      total: page.total,
      items: await listedEntries(page.items, known, options.decisions),
    })
  }

  async function one(
    known: EntryForms,
    id: string,
    principal: Principal,
    access: EntryAccess,
  ): Promise<Response> {
    const entry = await repo().byId(id)
    return entry
      ? Response.json({
          ...(await openedEntry(entry, known.of(entry), access, options.decisions)),
          sentFrom: await entryPlace(db, entry, principal),
        })
      : problem(404, { code: 'not-found', title: `There is no entry ${id}` })
  }

  async function csv(
    url: URL,
    principal: Principal,
    form: EntryForm,
    sensitive: boolean,
  ): Promise<Response> {
    const found = await filters(url, principal)
    if (found instanceof Response) return found
    const result = await formEntriesCsv(db, form, found, { includeSensitive: sensitive })
    if (!result.ok) return problem(403, { code: 'needs-sensitive', title: result.reason })
    return new Response(result.csv, {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="${result.fileName}"`,
      },
    })
  }

  async function remove(
    request: Request,
    principal: Principal,
    sensitive: boolean,
  ): Promise<Response> {
    const said = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const ids = Array.isArray(said.ids)
      ? said.ids.filter((id): id is string => typeof id === 'string')
      : []
    const where = Array.isArray(said.where)
      ? (said.where as Array<Record<string, unknown>>).flatMap((w) =>
          typeof w.field === 'string' && typeof w.value === 'string'
            ? [{ field: w.field, value: w.value }]
            : [],
        )
      : []
    if (ids.length > 0 === where.length > 0)
      return problem(400, {
        code: 'invalid',
        title: 'Name the entries by their ids, or by what their fields hold: one of the two',
      })
    const needsSensitive = (fields: readonly string[]) =>
      problem(403, {
        code: 'needs-sensitive',
        title: `Finding entries by ${[...new Set(fields)].join(', ')} needs sensitive-data access: a form marks it sensitive, or no longer has it.`,
      })
    let forms: EntryForm[] = []
    if (where.length > 0) {
      const known = await options.entryForms()
      const fieldIn = (form: EntryForm, named: string) =>
        form.fields?.find((field) => field.alias.toLowerCase() === named.trim().toLowerCase())
      if (said.allForms === true)
        forms = (await formsWithEntries(known, repo())).filter((form) =>
          where.every(({ field }) => fieldIn(form, field)),
        )
      else {
        const form = typeof said.form === 'string' ? await formNamed(known, said.form) : undefined
        if (!form) return noForm()
        forms = [form]
      }
      // What a deletion finds says what an answer is, so it takes what reading the answer does.
      const withheld = sensitive
        ? []
        : where
            .map(({ field }) => field)
            .filter((field) =>
              forms.some((form) => form.fields && fieldIn(form, field)?.sensitive !== false),
            )
      if (withheld.length > 0) return needsSensitive(withheld)
    }
    try {
      const done = await deleteFormEntries(
        db,
        principal,
        ids.length > 0 ? { ids } : { forms, where },
        {
          sensitive,
          dryRun: said.dryRun === true,
          source: 'request',
          forwardedFor: request.headers.get('x-forwarded-for'),
          files: options.files,
        },
      )
      return Response.json({ dryRun: said.dryRun === true, ...done })
    } catch (error) {
      if (error instanceof EntryAnswerWithheld) return needsSensitive([error.field])
      if (error instanceof EntryTargetRefused)
        return problem(404, { code: 'not-found', title: error.message })
      throw error
    }
  }

  /** Story 542: entries approved or rejected by id, each as the back office does it. */
  async function decideAll(
    request: Request,
    principal: Principal,
    decide: NonNullable<FormEntryRouteOptions['decide']>,
  ): Promise<Response> {
    const said = (await request.json().catch(() => ({}))) as { ids?: unknown; state?: unknown }
    const ids = Array.isArray(said.ids)
      ? said.ids.filter((id): id is string => typeof id === 'string' && id !== '')
      : []
    const state = said.state
    if (ids.length === 0 || (state !== 'approved' && state !== 'rejected'))
      return problem(400, {
        code: 'bad-request',
        title: 'Name the entries by their ids, and say approved or rejected',
      })
    const decided: Array<{ id: string; state: string }> = []
    const missing: string[] = []
    for (const id of ids) {
      const done = await decide(request, principal, id, state)
      if (done) decided.push({ id: done.id, state: done.state })
      else missing.push(id)
    }
    return Response.json({ decided, missing })
  }

  /** Story 743: an entry kept as `site().entries.store` keeps one, its refusals the same. */
  async function add(request: Request, principal: Principal, store: StoreEntry): Promise<Response> {
    const said = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const answers = answersIn(said.answers)
    if (!isText(said.type) || !answers)
      return problem(400, {
        code: 'bad-request',
        title: 'Name the type, and give its answers as fields with their values',
      })
    const { type } = said
    const asked = isText(said.language) ? said.language : undefined
    const culture = asked && (await options.knownLanguage?.(asked))
    if (asked && !culture)
      return problem(400, { code: 'bad-request', title: `This site has no language "${asked}".` })
    const kept = await withSiteWrites({ via: VIA, source: 'request' }, () =>
      store(
        {
          type: { alias: type },
          answers,
          from: 'form',
          ...(Array.isArray(said.fields) ? { fields: said.fields.filter(isText) } : {}),
          ...(isText(said.name) ? { name: said.name } : {}),
        },
        { culture: culture ?? null },
      ),
    )
    if (!kept.isOk())
      return problem(kept.status, {
        code: REFUSED[kept.status],
        title: kept.message ?? 'The entry was refused',
        ...(kept.errors.length > 0 ? { errors: kept.errors } : {}),
      })
    const entry = await new FormEntryRepository(db).byId(kept.value.key)
    await recordAudit(db, {
      category: 'content',
      action: 'Added form entry',
      source: 'request',
      userKey: principal.id,
      userName: principal.name,
      entityType: 'FormEntry',
      entityKey: kept.value.key,
      entityName: entry?.formAlias ?? type,
      forwardedFor: request.headers.get('x-forwarded-for'),
    })
    return Response.json(
      {
        entry: {
          id: kept.value.key,
          form: { key: entry?.formKey, alias: entry?.formAlias },
          state: entry?.state,
          culture: entry?.culture ?? null,
          values: kept.value.values,
        },
        ignored: kept.value.ignored,
      },
      { status: 201 },
    )
  }

  /** Story 745: what failed once an entry was decided, tried again as the Inbox does. */
  async function tryAgain(
    request: Request,
    principal: Principal,
    retry: NonNullable<FormEntryRouteOptions['retry']>,
  ): Promise<Response> {
    const { id } = (await request.json().catch(() => ({}))) as { id?: unknown }
    if (typeof id !== 'string' || id === '')
      return problem(400, { code: 'bad-request', title: 'Name the entry by its id' })
    const done = await retry(request, principal, id)
    if (done === 'missing')
      return problem(404, { code: 'not-found', title: `There is no entry ${id}` })
    if (done === 'not-failed') return problem(409, { code: 'conflict', title: NOT_FAILED })
    return Response.json({ id })
  }

  const NEEDS_PERSON = {
    code: 'needs-person',
    title: 'Form entries need a person',
    detail: 'Sign in as yourself: CI cannot do this.',
  }

  /** A read of entries, for a person who may. */
  const reading =
    (answer: (context: RemoteContext, access: EntryAccess, named: string) => Promise<Response>) =>
    async (context: RemoteContext, params: Record<string, string>): Promise<Response> => {
      if (context.principal.ci) return problem(403, NEEDS_PERSON)
      const access = entryAccess(context.principal)
      if (!access.read) return forbidden('read form entries')
      return answer(context, access, params.id ?? '')
    }

  const answer = async (
    { request, url, principal }: RemoteContext,
    named?: string,
    csvAsked?: boolean,
  ): Promise<Response> => {
    if (principal.ci) return problem(403, NEEDS_PERSON)
    const access = entryAccess(principal)
    // Each a name no form may have, so that none is read as one.
    const asks = (word: TakenFormName) => named === word
    if (asks('delete')) {
      if (request.method !== 'POST') return new Response(null, { status: 405 })
      if (!access.manage) return mayNotChange('delete')
      const level = options.levelRefusal()
      if (level) return level
      return remove(request, principal, access.sensitive)
    }
    if (asks('state') && options.decide) {
      if (request.method !== 'POST') return new Response(null, { status: 405 })
      if (!access.manage) return mayNotChange('review')
      const level = options.levelRefusal()
      if (level) return level
      return decideAll(request, principal, options.decide)
    }
    if (asks('retry') && options.retry) {
      if (request.method !== 'POST') return new Response(null, { status: 405 })
      if (!access.manage) return mayNotChange('review')
      const level = options.levelRefusal()
      if (level) return level
      return tryAgain(request, principal, options.retry)
    }
    if (asks('add') && request.method === 'POST' && options.store) {
      if (!access.manage) return mayNotChange('add')
      const level = options.levelRefusal()
      if (level) return level
      return add(request, principal, options.store)
    }
    if (request.method !== 'GET') return new Response(null, { status: 405 })
    if (!access.read) return forbidden('read form entries')
    if (named === undefined || asks('forms')) return listForms()
    const known = await options.entryForms()
    const form = await formNamed(known, named)
    // What a deleted form asked is gone, so nothing says what its columns are.
    if (!form || (csvAsked && !form.fields)) return noForm()
    return csvAsked
      ? csv(url, principal, form, access.sensitive)
      : list(url, principal, known, form, access.sensitive)
  }

  const routes = routeTable<RemoteContext>([
    any('form-entries', 'allowed', (context) => answer(context)),
    read(
      'form-entries/all/list',
      reading(async ({ url, principal }, { sensitive }) => {
        const known = await options.entryForms()
        const named = url.searchParams.get('form')
        const form = named ? await formNamed(known, named) : undefined
        return named && !form ? noForm() : list(url, principal, known, form, sensitive)
      }),
    ),
    read(
      'form-entries/entry/:id',
      reading(async ({ principal }, access, id) =>
        one(await options.entryForms(), id, principal, access),
      ),
    ),
    any('form-entries/:named', 'allowed', (context, { named }) => answer(context, named)),
    any('form-entries/:named/csv', 'allowed', (context, { named }) => answer(context, named, true)),
  ])

  return {
    capabilities: [
      FORM_ENTRIES,
      FORM_ENTRY_READS,
      ...(options.decide ? [FORM_ENTRY_DECISIONS] : []),
      ...(options.store ? [FORM_ENTRY_ADD] : []),
      ...(options.retry ? [FORM_ENTRY_RETRIES] : []),
    ],
    routes,
    /** Answers one of these routes, or undefined when `what` is none of them. */
    handle(
      request: Request,
      url: URL,
      principal: Principal,
      what: string,
    ): Promise<Response | undefined> {
      return routes.handle(request, what, { request, url, principal }, options.gate)
    },
  }
}
