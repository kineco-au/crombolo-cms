/**
 * What waits on a person (story 595): the page approvals at a stage they may decide, the form
 * entries they may review, the comments they have yet to read (story 583) and the translations
 * back for them to review (story 600), newest first. One answer for the Inbox, the count on its
 * tab and `crombolo inbox`. docs/workflows.md, "The Inbox".
 */
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import { normaliseUuid, type SchemaForm } from '@crombolo/core'
import {
  type ApprovalAction,
  ApprovalRepository,
  type Db,
  type FormEntry,
  FormEntryRepository,
  type FormEntryState,
  UserRepository,
} from '@crombolo/data'
import type { Approvals, RequestView } from './approvals.ts'
import { entryAccess } from './form-entries-api.ts'
import { entriesShown, reviewed, saysOf } from './form-entries-routes.ts'
import { formsByKey } from './forms.ts'
import { ENTRY_FILTERS, type EntryFilters, entryFiltersOf } from './inbox-query.ts'
import type { PageComments, UnreadView } from './page-comments.ts'
import type { InboxTranslation, Translations } from './translation.ts'

/** The event a signed-in back office hears when what waits on people changes. */
export const INBOX_CHANGED_EVENT = {
  eventSource: 'Crombolo:Inbox',
  eventType: 'Changed',
  key: '00000000-0000-0000-0000-000000000000',
} as const

/** The capability a site offers `inbox` under, over the remote protocol. */
export const INBOX = 'inbox'

/** Offered beside it where the list can be chosen from (story 632). */
export const INBOX_FILTERS = 'inbox-filters'

/** Offered where the Inbox lists translations back for review (story 600). */
export const INBOX_TRANSLATIONS = 'inbox-translations'

export const INBOX_KINDS = ['approval', 'entry', 'comment', 'translation'] as const
export type InboxKind = (typeof INBOX_KINDS)[number]

export interface InboxApproval {
  kind: 'approval'
  key: string
  page: { key: string; name: string; variant: string }
  action: ApprovalAction
  schedule: RequestView['schedule']
  workflow: { alias: string; name: string }
  /** The names of the stages it waits at. */
  stages: string[]
  state: RequestView['state']
  sentBy: { key: string; name: string }
  at: string
}

export interface InboxEntry {
  kind: 'entry'
  key: string
  form: { key: string; name: string }
  at: string
}

/** An entry as the Inbox lists it, with the start of what it says, nothing sensitive in it. */
export interface InboxEntryListed extends InboxEntry {
  state: FormEntryState
  /** Whether its form waits for someone to review its entries. */
  reviewed: boolean
  spam: boolean
  culture: string | null
  says: string
}

export type InboxListed =
  | InboxApproval
  | InboxEntryListed
  | (InboxComment & { state: 'read' | 'unread' })
  | InboxTranslation

export type { InboxTranslation }

/** What a list is narrowed to; all but `show` of the filters are of form entries alone. */
export interface InboxQuery extends EntryFilters {
  kind?: InboxKind
  skip: number
  take: number
}

export interface InboxList {
  total: number
  /** How many each kind has, unnarrowed, for the kinds this person may read. */
  counts: Partial<Record<InboxKind, number>>
  /** The languages the form chosen was filled in. */
  languages: string[]
  items: InboxListed[]
}

/** A comment that mentions them, or answers a thread they wrote in, until it is read (story 583). */
export interface InboxComment extends UnreadView {
  kind: 'comment'
}

export type InboxItem = InboxApproval | InboxEntry | InboxComment | InboxTranslation

export interface InboxPage {
  total: number
  items: InboxItem[]
}

export interface InboxOptions {
  db: Db
  approvals?: Approvals
  comments?: Pick<PageComments, 'unread'>
  translations?: Pick<Translations, 'inbox'>
  forms(): readonly SchemaForm[]
}

export interface Inbox {
  /** The list as it is narrowed, newest first (story 632). */
  list(principal: Principal, query: InboxQuery): Promise<InboxList>
  /** A page of what waits on this person, with how much waits in all; `take` 0 only counts. */
  waitingFor(principal: Principal, skip?: number, take?: number): Promise<InboxPage>
}

export function createInbox({ db, approvals, comments, translations, forms }: InboxOptions): Inbox {
  async function approvalsFor(principal: Principal): Promise<RequestView[]> {
    if (!approvals || !hasSection(principal, 'workflow')) return []
    return (await approvals.waitingFor(principal)).filter((r) => r.state === 'waiting')
  }

  /** The newest `limit` entries of each reviewed form, and how many wait in all. */
  async function entriesFor(principal: Principal, limit: number) {
    const found: Array<{ entry: FormEntry; form: SchemaForm }> = []
    let total = 0
    if (!entryAccess(principal).read) return { total, found }
    const entries = new FormEntryRepository(db)
    for (const form of forms().filter(reviewed)) {
      const page = await entries.list({
        formKey: form.key ?? form.alias,
        state: 'submitted',
        take: Math.max(1, limit),
      })
      total += page.total
      found.push(...page.items.map((entry) => ({ entry, form })))
    }
    return { total, found }
  }

  async function named(views: readonly RequestView[]): Promise<InboxApproval[]> {
    const keys = [...new Set(views.map((view) => view.requestedBy))]
    const names = new Map(
      (keys.length > 0 ? await new UserRepository(db).byKeys(keys) : []).map((user) => [
        normaliseUuid(user.key),
        user.name,
      ]),
    )
    return views.map((view) => {
      const waiting = new Set(
        view.stages.filter((stage) => stage.state === 'waiting').map((stage) => stage.alias),
      )
      return {
        kind: 'approval',
        key: view.key,
        page: { key: view.nodeKey, name: view.nodeName, variant: view.variant },
        action: view.action,
        schedule: view.schedule,
        workflow: { alias: view.workflow.alias, name: view.workflow.name },
        stages: view.workflow.stages
          .filter((s) => waiting.has(s.alias))
          .map((s) => s.name ?? s.alias),
        state: view.state,
        sentBy: {
          key: view.requestedBy,
          name: names.get(normaliseUuid(view.requestedBy)) ?? view.requestedBy,
        },
        at: view.requestedAt,
      }
    })
  }

  /** Something to list, before the page it falls on is known. */
  interface Found {
    key: string
    at: number
    item: () => Promise<InboxListed>
  }

  async function requestsShown(principal: Principal, show: EntryFilters['show'], limit: number) {
    if (show === 'you') {
      const views = await approvalsFor(principal)
      return {
        total: views.length,
        found: views.map(
          (view): Found => ({
            key: view.key,
            at: Date.parse(view.requestedAt),
            item: async () => (await named([view]))[0] as InboxApproval,
          }),
        ),
      }
    }
    const page = await new ApprovalRepository(db).newest(show === 'done' ? 'decided' : 'all', limit)
    return {
      total: page.total,
      found: page.items.map(
        (request): Found => ({
          key: request.key,
          at: request.requestedAt.getTime(),
          item: async () =>
            (
              await named((await approvals?.byKeys(principal, [request.key])) ?? [])
            )[0] as InboxApproval,
        }),
      ),
    }
  }

  async function entriesListed(principal: Principal, query: InboxQuery, limit: number) {
    const { sensitive } = entryAccess(principal)
    const page = await entriesShown(db, forms(), query, 0, limit)
    const byKey = formsByKey(forms())
    return {
      total: page.total,
      found: page.items.map((entry): Found => {
        const form = byKey.get(entry.formKey)
        return {
          key: entry.id,
          at: entry.createDate.getTime(),
          item: async () => ({
            kind: 'entry',
            key: entry.id,
            form: { key: entry.formKey, name: form?.name ?? entry.formAlias },
            at: entry.createDate.toISOString(),
            state: entry.state,
            reviewed: reviewed(form),
            spam: entry.spam,
            culture: entry.culture,
            says: saysOf(entry, form, sensitive),
          }),
        }
      }),
    }
  }

  async function commentsShown(principal: Principal, show: EntryFilters['show']) {
    const which = { you: 'unread', everything: 'all', done: 'read' } as const
    const all = (await comments?.unread(principal, which[show])) ?? []
    return {
      total: all.length,
      found: all.map(
        (comment): Found => ({
          key: comment.key,
          at: Date.parse(comment.at),
          item: async () => ({
            kind: 'comment',
            ...comment,
            state: comment.read ? 'read' : 'unread',
          }),
        }),
      ),
    }
  }

  async function translationsShown(principal: Principal, show: EntryFilters['show']) {
    const found = (await translations?.inbox(principal, show)) ?? []
    return {
      total: found.length,
      found: found.map(
        (back): Found => ({ key: back.key, at: back.at.getTime(), item: back.item }),
      ),
    }
  }

  return {
    async list(principal, query) {
      const limit = query.skip + query.take
      const narrowed = ENTRY_FILTERS.some((name) => query[name] !== undefined)
      const may: Record<InboxKind, boolean> = {
        approval: approvals !== undefined && hasSection(principal, 'workflow'),
        entry: entryAccess(principal).read,
        comment: comments !== undefined && hasSection(principal, 'content'),
        translation: translations !== undefined,
      }
      const read = (kind: InboxKind, take: number, filters: InboxQuery) =>
        kind === 'approval'
          ? requestsShown(principal, query.show, take)
          : kind === 'entry'
            ? entriesListed(principal, filters, take)
            : kind === 'comment'
              ? commentsShown(principal, query.show)
              : translationsShown(principal, query.show)
      const plain: InboxQuery = { show: query.show, skip: 0, take: 0 }
      const counts: InboxList['counts'] = {}
      const found: Found[] = []
      let total = 0
      for (const kind of INBOX_KINDS) {
        if (!may[kind]) continue
        const wanted = query.kind === undefined || query.kind === kind
        const filters = kind === 'entry' && query.kind === 'entry' ? query : plain
        const page = await read(kind, wanted ? limit : 0, filters)
        counts[kind] =
          kind === 'entry' && filters === query && narrowed
            ? (await read(kind, 0, plain)).total
            : page.total
        if (!wanted) continue
        total += page.total
        found.push(...page.found)
      }
      found.sort((a, b) => b.at - a.at || a.key.localeCompare(b.key))
      const items: InboxListed[] = []
      for (const each of found.slice(query.skip, limit)) items.push(await each.item())
      const languages =
        may.entry && query.kind === 'entry' && query.form
          ? await new FormEntryRepository(db).languages(query.form)
          : []
      return { total, counts, languages, items }
    },

    async waitingFor(principal, skip = 0, take = 25) {
      const requests = await approvalsFor(principal)
      const entries = await entriesFor(principal, take === 0 ? 0 : skip + take)
      const unread = (await comments?.unread(principal)) ?? []
      const back = (await translations?.inbox(principal, 'you')) ?? []
      const total = requests.length + entries.total + unread.length + back.length
      if (take === 0) return { total, items: [] }
      const items: InboxItem[] = [
        ...(await named(requests)),
        ...(await Promise.all(back.map((each) => each.item()))),
        ...unread.map((item): InboxComment => ({ kind: 'comment', ...item })),
        ...entries.found.map(
          ({ entry, form }): InboxEntry => ({
            kind: 'entry',
            key: entry.id,
            form: { key: form.key ?? form.alias, name: form.name },
            at: entry.createDate.toISOString(),
          }),
        ),
      ]
      items.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.key.localeCompare(b.key))
      return { total, items: items.slice(skip, skip + take) }
    },
  }
}

/**
 * What answers a query: the list as it is narrowed once it names `show`, `kind` or `form`, and
 * what waits on the reader otherwise, as every release has; undefined when it asks for neither.
 */
export async function answerInbox(
  inbox: Inbox,
  principal: Principal,
  query: URLSearchParams,
): Promise<InboxPage | InboxList | undefined> {
  const page = inboxPageOf(query)
  if (!page) return undefined
  if (!['show', 'kind', 'form'].some((name) => query.has(name)))
    return inbox.waitingFor(principal, page.skip, page.take)
  const filters = entryFiltersOf(query)
  // A form is of entries alone, so naming one asks for them.
  const kind = (query.get('kind') || (filters?.form ? 'entry' : undefined)) as InboxKind | undefined
  if (!filters || (kind && !INBOX_KINDS.includes(kind))) return undefined
  return inbox.list(principal, { ...filters, ...page, ...(kind ? { kind } : {}) })
}

/** The page of the inbox a query asks for, or undefined when it is not whole numbers in range. */
export function inboxPageOf(query: URLSearchParams): { skip: number; take: number } | undefined {
  const skip = Number(query.get('skip') ?? 0)
  const take = Number(query.get('take') ?? 25)
  return Number.isInteger(skip) && skip >= 0 && Number.isInteger(take) && take >= 0 && take <= 100
    ? { skip, take }
    : undefined
}
