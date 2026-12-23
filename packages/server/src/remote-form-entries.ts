/**
 * The remote protocol's routes for form entries (story 243): the forms and how many entries
 * each holds, a form's entries listed and as CSV, and entries deleted by id or by what a
 * field holds, as Forms → Entries does, under the same form permissions. The command line
 * runs these routes on a hosted site and, in process, on a local one.
 */
import type { Principal } from '@crombolo/api-management/domain'
import { allFormFields, type FormTypes, type SchemaForm } from '@crombolo/core'
import { type Db, FormEntryRepository, listLibraryForms } from '@crombolo/data'
import type { EntryAsked } from '@crombolo/render'
import { recordAudit } from './adapters/audit.ts'
import {
  deleteFormEntries,
  EntryTargetRefused,
  entryAccess,
  formEntriesCsv,
} from './form-entries-api.ts'
import { openFields, parseEntryState, redactSensitive } from './forms.ts'
import type { RemoteContext } from './remote-context.ts'
import { any, type Gate, routeTable } from './route-table.ts'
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
  /** The site's forms, as the renderer reads them. */
  forms(): readonly SchemaForm[]
  /** A form with its dictionary words resolved, as the back office's CSV uses it. */
  resolve(form: SchemaForm): Promise<SchemaForm>
  types(): FormTypes
  problem(status: number, body: Problem): Response
  /** A refusal when the site's remote access level takes no changes to content. */
  levelRefusal(): Response | undefined
  /** Approves, rejects or reopens an entry, as the back office does (story 542). */
  decide?(
    request: Request,
    principal: Principal,
    id: string,
    state: 'approved' | 'rejected' | 'submitted',
  ): Promise<{ id: string; state: string } | undefined>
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
  const forbidden = (what: string) =>
    problem(403, { code: 'forbidden', title: `You may not ${what} here` })

  /** A form by its alias or key. */
  const formNamed = (named: string) =>
    options.forms().find((form) => form.alias === named || (form.key ?? form.alias) === named)

  /** A Library form by its key or name, `none` for entries that came through none. */
  async function libraryNamed(named: string | null): Promise<string | null | undefined | 'bad'> {
    if (named === null || named === '') return undefined
    if (named === 'none') return null
    const found = (await listLibraryForms(db)).find(
      (item) => item.key === named || item.name.toLowerCase() === named.toLowerCase(),
    )
    return found ? found.key : 'bad'
  }

  async function listForms(): Promise<Response> {
    const entries = new FormEntryRepository(db)
    const library = await listLibraryForms(db)
    const items = []
    for (const form of options.forms()) {
      const key = form.key ?? form.alias
      items.push({
        alias: form.alias,
        name: form.name,
        key,
        entries: await entries.count(key),
        libraryForms: library
          .filter((item) => item.formKey === key)
          .map((item) => ({ key: item.key, name: item.name })),
      })
    }
    return Response.json({ items })
  }

  async function filters(url: URL) {
    const library = await libraryNamed(url.searchParams.get('library'))
    const since = dateParam(url.searchParams.get('since'))
    const until = dateParam(url.searchParams.get('until'))
    if (library === 'bad')
      return problem(404, { code: 'not-found', title: 'There is no such Library form' })
    if (since === 'bad' || until === 'bad')
      return problem(400, { code: 'bad-query', title: 'since and until are dates' })
    return {
      ...(library !== undefined ? { libraryKey: library } : {}),
      ...(since ? { from: since } : {}),
      ...(until ? { to: until } : {}),
    }
  }

  async function list(url: URL, form: SchemaForm, sensitive: boolean): Promise<Response> {
    const found = await filters(url)
    if (found instanceof Response) return found
    const skip = Number(url.searchParams.get('skip') ?? 0)
    const take = Number(url.searchParams.get('take') ?? 100)
    if (!Number.isInteger(skip) || skip < 0 || !Number.isInteger(take) || take < 1 || take > 1000)
      return problem(400, {
        code: 'bad-query',
        title: 'skip and take are whole numbers, take 1–1000',
      })
    const key = form.key ?? form.alias
    const entries = new FormEntryRepository(db)
    const page = await entries.list({
      formKey: key,
      ...found,
      state: parseEntryState(url.searchParams.get('state')),
      skip,
      take,
    })
    return Response.json({
      form: { alias: form.alias, name: form.name, key },
      total: page.total,
      items: page.items.map((entry) => ({
        ...entry,
        values: redactSensitive(entry, form, sensitive),
      })),
    })
  }

  async function csv(url: URL, form: SchemaForm, sensitive: boolean): Promise<Response> {
    const found = await filters(url)
    if (found instanceof Response) return found
    const result = await formEntriesCsv(
      db,
      await options.resolve(form),
      { formKey: form.key ?? form.alias, ...found },
      { includeSensitive: sensitive, types: options.types() },
    )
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
    let formKeys: string[] = []
    if (where.length > 0) {
      if (said.allForms === true)
        formKeys = options
          .forms()
          .filter((form) =>
            where.every(({ field }) =>
              allFormFields(form).some((f) => f.alias.toLowerCase() === field.toLowerCase()),
            ),
          )
          .map((form) => form.key ?? form.alias)
      else {
        const form = typeof said.form === 'string' ? formNamed(said.form) : undefined
        if (!form) return problem(404, { code: 'not-found', title: 'There is no such form' })
        formKeys = [form.key ?? form.alias]
      }
      // What a deletion finds says what an answer is, so it takes what reading the answer does.
      const withheld = sensitive
        ? []
        : where
            .map(({ field }) => field)
            .filter((field) =>
              options
                .forms()
                .some(
                  (form) =>
                    formKeys.includes(form.key ?? form.alias) &&
                    !openFields(form).has(field.trim().toLowerCase()),
                ),
            )
      if (withheld.length > 0)
        return problem(403, {
          code: 'needs-sensitive',
          title: `Finding entries by ${[...new Set(withheld)].join(', ')} needs sensitive-data access: a form marks it sensitive, or no longer has it.`,
        })
    }
    try {
      const done = await deleteFormEntries(
        db,
        principal,
        ids.length > 0 ? { ids } : { formKeys, where },
        {
          dryRun: said.dryRun === true,
          source: 'request',
          forwardedFor: request.headers.get('x-forwarded-for'),
        },
      )
      return Response.json({ dryRun: said.dryRun === true, ...done })
    } catch (error) {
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

  const answer = async (
    { request, url, principal }: RemoteContext,
    named?: string,
    csvAsked?: boolean,
  ): Promise<Response> => {
    if (principal.ci)
      return problem(403, {
        code: 'needs-person',
        title: 'Form entries need a person',
        detail: 'Sign in as yourself: CI cannot do this.',
      })
    const access = entryAccess(principal)
    if (named === 'delete') {
      if (request.method !== 'POST') return new Response(null, { status: 405 })
      if (!access.manage) return forbidden('delete form entries')
      const level = options.levelRefusal()
      if (level) return level
      return remove(request, principal, access.sensitive)
    }
    if (named === 'state' && options.decide) {
      if (request.method !== 'POST') return new Response(null, { status: 405 })
      if (!access.manage) return forbidden('review form entries')
      const level = options.levelRefusal()
      if (level) return level
      return decideAll(request, principal, options.decide)
    }
    if (named === 'add' && request.method === 'POST' && options.store) {
      if (!access.manage) return forbidden('add form entries')
      const level = options.levelRefusal()
      if (level) return level
      return add(request, principal, options.store)
    }
    if (request.method !== 'GET') return new Response(null, { status: 405 })
    if (!access.read) return forbidden('read form entries')
    if (named === undefined || named === 'forms') return listForms()
    const form = formNamed(named)
    if (!form) return problem(404, { code: 'not-found', title: 'There is no such form' })
    return csvAsked ? csv(url, form, access.sensitive) : list(url, form, access.sensitive)
  }

  const routes = routeTable<RemoteContext>([
    any('form-entries', 'allowed', (context) => answer(context)),
    any('form-entries/:named', 'allowed', (context, { named }) => answer(context, named)),
    any('form-entries/:named/csv', 'allowed', (context, { named }) => answer(context, named, true)),
  ])

  return {
    capabilities: [
      FORM_ENTRIES,
      ...(options.decide ? [FORM_ENTRY_DECISIONS] : []),
      ...(options.store ? [FORM_ENTRY_ADD] : []),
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
