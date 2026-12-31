/**
 * What waits on a person (story 595): the workspaces sent for approval (story 666) at a stage
 * they may decide, the form entries they may review, the comments they
 * have yet to read (story 583) and the translations back for them to review (story 600),
 * newest first. One answer for the Inbox, the count on its tab and `crombolo inbox`.
 * docs/workflows.md, "The Inbox".
 */
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import {
  ApprovalNoticeRepository,
  type Db,
  type FormEntry,
  FormEntryRepository,
  type FormEntryState,
  WorkspaceHandoverRepository,
  workflowsAreOn,
} from '@crombolo/data'
import type { Approvals } from './approvals.ts'
import type { EntryDecisions } from './entry-decisions.ts'
import {
  type EntryColumn,
  type EntryForm,
  type EntryForms,
  entryColumns,
  reviewedForms,
  type ShownAnswer,
  saysOf,
  shownAnswers,
} from './entry-forms.ts'
import { entryPages } from './entry-pages.ts'
import { entryAccess } from './form-entries-api.ts'
import { type EntryFailed, entriesShown } from './form-entries-routes.ts'
import { ENTRY_FILTERS, type EntryFilters, entryFiltersOf } from './inbox-query.ts'
import type { PageComments, UnreadView } from './page-comments.ts'
import type { PublishRequests } from './publish-requests.ts'
import type { InboxTranslation, Translations } from './translation.ts'
import type { WorkspaceRequests, WorkspaceRequestView } from './workspace-requests.ts'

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

export const INBOX_KINDS = [
  'approval',
  'entry',
  'comment',
  'translation',
  'handover',
  'not-approved',
  'ready',
  'cannot-publish',
  'not-published',
  'time-removed',
  'request',
] as const
export type InboxKind = (typeof INBOX_KINDS)[number]

/**
 * Story 666: a workspace sent for approval, one item however many of its workflows wait on
 * the person; listed and counted with the approvals.
 */
export interface InboxWorkspace {
  kind: 'workspace'
  /** The request's key. */
  key: string
  workspace: { key: string; name: string }
  workflows: Array<{ alias: string; name: string; state: string; stages: string[] }>
  state: WorkspaceRequestView['state']
  sentBy: { key: string; name: string }
  note: string | null
  at: string
}

/** Story 682: a workspace given to someone when its owner's rights were taken away. */
export interface InboxHandover {
  kind: 'handover'
  key: string
  workspace: { key: string; name: string }
  from: { key: string; name: string }
  by: { key: string; name: string } | null
  state: 'read' | 'unread'
  at: string
}

/**
 * Story 672: what an administrator published without approval, told to each approver of the
 * workflows it passed over, until they read it.
 */
export interface InboxNotApproved {
  kind: 'not-approved'
  key: string
  subject: { kind: 'workspace' | 'page' | 'item' | 'release'; key: string; name: string }
  workflows: string[]
  reason: string
  by: { key: string; name: string }
  state: 'read' | 'unread'
  at: string
}

/** Story 787: a workspace approved and waiting to be merged, told to its sender and holder. */
export interface InboxReady {
  kind: 'ready'
  key: string
  workspace: { key: string; name: string }
  workflows: string[]
  by: { key: string; name: string }
  state: 'read' | 'unread'
  at: string
}

/**
 * Story 788: a scheduled workspace that can't be, or was not, published, told to its scheduler.
 * Story 1122: `time-removed`, the time a page had that was taken off, told to its workspace's owner.
 */
export interface InboxGoLive {
  kind: 'cannot-publish' | 'not-published' | 'time-removed'
  key: string
  workspace?: { key: string; name: string }
  /** Story 790: the release it is about, in place of a workspace. */
  release?: { key: string; name: string }
  /** Story 1122: the page or Library item, where its time was in Main. */
  page?: { key: string; name: string }
  /** The time it was to go live at. */
  goLiveAt: string
  reason: string
  state: 'read' | 'unread'
  at: string
}

/**
 * Story 1138: a workspace someone asks this person to publish, while it waits; or, once whoever
 * was asked has answered, one this person asked for.
 */
export interface InboxRequest {
  kind: 'request'
  key: string
  workspace: { key: string; name: string; changeOnly?: true }
  /** Who asks, or who answered. */
  by: { key: string; name: string }
  state: 'waiting' | 'read' | 'unread'
  /** What it does, of what they may open; only while it waits. */
  does?: string
  /** How it was answered. */
  outcome?: 'published' | 'scheduled' | 'sent-back'
  note: string | null
  /** The time it was given. */
  goLiveAt?: string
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
  /** What was to happen once it was decided has failed (story 745); why is said in the entry. */
  failed?: EntryFailed
  /** Its answers, where one form's entries are asked for; a sensitive one withheld from everyone. */
  values?: ShownAnswer[]
}

export type InboxListed =
  | InboxWorkspace
  | InboxEntryListed
  | (InboxComment & { state: 'read' | 'unread' })
  | InboxTranslation
  | InboxHandover
  | InboxNotApproved
  | InboxReady
  | InboxGoLive
  | InboxRequest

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
  /** The pages its entries were sent from (story 749). */
  pages: Array<{ key: string | null; name: string | null }>
  /** The answers one form's entries are listed by, where one is asked for (story 744). */
  columns?: EntryColumn[]
  items: InboxListed[]
}

/** A comment that mentions them, or answers a thread they wrote in, until it is read (story 583). */
export interface InboxComment extends UnreadView {
  kind: 'comment'
}

export type InboxItem =
  | InboxWorkspace
  | InboxEntry
  | InboxComment
  | InboxTranslation
  | InboxHandover
  | InboxNotApproved
  | InboxReady
  | InboxGoLive
  | InboxRequest

export interface InboxPage {
  total: number
  items: InboxItem[]
}

export interface InboxOptions {
  db: Db
  approvals?: Approvals
  /** Story 666: workspaces sent for approval, where workspaces are on. */
  workspaceRequests?: () => Pick<WorkspaceRequests, 'involves' | 'list'> | undefined
  /** Story 1138: workspaces asked to be published, where workspaces are on. */
  publishRequests?: () => Pick<PublishRequests, 'waitingOn'> | undefined
  comments?: Pick<PageComments, 'unread'>
  translations?: Pick<Translations, 'inbox'>
  /** Story 682: workspaces handed to someone, where workspaces are on. */
  forms(): Promise<EntryForms>
  /** What a decision runs for an entry, for what has failed (story 745). */
  decisions?: EntryDecisions
}

export interface Inbox {
  /** The list as it is narrowed, newest first (story 632). */
  list(principal: Principal, query: InboxQuery): Promise<InboxList>
  /** A page of what waits on this person, with how much waits in all; `take` 0 only counts. */
  waitingFor(principal: Principal, skip?: number, take?: number): Promise<InboxPage>
}

/** Story 666: a workspace's request as the Inbox lists it. */
const workspaceItem = (view: WorkspaceRequestView): InboxWorkspace => ({
  kind: 'workspace',
  key: view.key,
  workspace: view.workspace,
  workflows: view.workflows.map((w) => ({
    alias: w.workflow.alias,
    name: w.workflow.name,
    state: w.state,
    stages: w.stages.filter((s) => s.state === 'waiting').map((s) => s.name),
  })),
  state: view.state,
  sentBy: view.sentBy,
  note: view.note,
  at: view.sentAt,
})

export function createInbox({
  db,
  approvals,
  workspaceRequests,
  publishRequests,
  comments,
  translations,
  forms,
  decisions,
}: InboxOptions): Inbox {
  /** What this person was told of a workspace, a page or an item, as `show` asks. */
  async function noticesShown(principal: Principal, show: EntryFilters['show']) {
    if (!approvals) return []
    const which = { you: 'unread', everything: 'all', done: 'read' } as const
    return new ApprovalNoticeRepository(db).toldTo(principal.id, which[show])
  }

  /** Story 787: the workspaces approved and ready to merge, told to this person. */
  async function readyShown(principal: Principal, show: EntryFilters['show']) {
    return (await noticesShown(principal, show))
      .filter((n) => n.kind === 'ready')
      .map(
        (n): InboxReady => ({
          kind: 'ready',
          key: String(n.id),
          workspace: { key: n.subject.key, name: n.subject.name },
          workflows: n.workflows,
          by: n.by,
          state: n.readAt ? 'read' : 'unread',
          at: n.at.toISOString(),
        }),
      )
  }

  /** Story 788: the workspaces this person scheduled that can't be, or were not, published. */
  async function goLiveShown(
    principal: Principal,
    show: EntryFilters['show'],
    kind?: InboxGoLive['kind'],
  ) {
    return (await noticesShown(principal, show)).flatMap((n): InboxGoLive[] =>
      (n.kind === 'cannot-publish' || n.kind === 'not-published' || n.kind === 'time-removed') &&
      (!kind || n.kind === kind)
        ? [
            {
              kind: n.kind,
              key: String(n.id),
              [n.subject.kind === 'item' ? 'page' : n.subject.kind]: {
                key: n.subject.key,
                name: n.subject.name,
              },
              goLiveAt: (n.goLiveAt ?? n.at).toISOString(),
              reason: n.reason,
              state: n.readAt ? 'read' : 'unread',
              at: n.at.toISOString(),
            },
          ]
        : [],
    )
  }

  /** Story 1138: those asked of this person, and how those they asked for were answered. */
  async function askedShown(principal: Principal, show: EntryFilters['show']) {
    const waiting = show === 'done' ? [] : ((await publishRequests?.()?.waitingOn(principal)) ?? [])
    const found = waiting.map(({ request, workspace, item }) => ({
      key: request.key,
      at: request.sentAt.getTime(),
      item: async (): Promise<InboxRequest> => ({
        kind: 'request',
        key: request.key,
        workspace: {
          key: workspace.key,
          name: workspace.name,
          ...(workspace.changeOnly ? { changeOnly: true } : {}),
        },
        state: 'waiting',
        note: request.note,
        at: request.sentAt.toISOString(),
        ...(await item()),
      }),
    }))
    for (const n of await noticesShown(principal, show)) {
      const outcome = n.kind
      if (outcome !== 'published' && outcome !== 'scheduled' && outcome !== 'sent-back') continue
      found.push({
        key: String(n.id),
        at: n.at.getTime(),
        item: async () => ({
          kind: 'request',
          key: String(n.id),
          workspace: { key: n.subject.key, name: n.subject.name },
          by: n.by,
          state: n.readAt ? 'read' : 'unread',
          outcome,
          note: n.reason || null,
          ...(n.goLiveAt ? { goLiveAt: n.goLiveAt.toISOString() } : {}),
          at: n.at.toISOString(),
        }),
      })
    }
    return { total: found.length, found }
  }

  /** Story 672: what was published without approval, told to this person, as `show` asks. */
  async function notApprovedShown(principal: Principal, show: EntryFilters['show']) {
    const all = (await noticesShown(principal, show)).filter((n) => n.kind === null)
    return all.map(
      (n): InboxNotApproved => ({
        kind: 'not-approved',
        key: String(n.id),
        subject: n.subject,
        workflows: n.workflows,
        reason: n.reason,
        by: n.by,
        state: n.readAt ? 'read' : 'unread',
        at: n.at.toISOString(),
      }),
    )
  }

  /** Story 682: the workspaces handed to this person, as `show` asks. */
  async function handoversShown(principal: Principal, show: EntryFilters['show']) {
    const which = { you: 'unread', everything: 'all', done: 'read' } as const
    const all = await new WorkspaceHandoverRepository(db).toldTo(principal.id, which[show])
    return all.map(
      (h): InboxHandover => ({
        kind: 'handover',
        key: String(h.id),
        workspace: { key: h.workspace.key, name: h.workspace.name },
        from: h.from,
        by: h.by,
        state: h.readAt ? 'read' : 'unread',
        at: h.at.toISOString(),
      }),
    )
  }

  /** Story 666: the workspaces' requests to list, waiting on this person or as `show` asks. */
  async function workspacesShown(
    principal: Principal,
    show: EntryFilters['show'],
    limit: number,
  ): Promise<{ total: number; items: WorkspaceRequestView[] }> {
    const requests = workspaceRequests?.()
    if (!requests || !approvals) return { total: 0, items: [] }
    if (!(await workflowsAreOn(db))) return { total: 0, items: [] }
    if (show === 'you') return requests.list(principal, { mine: true })
    const done = await requests.list(principal, { history: true, take: Math.max(1, limit) })
    if (show === 'done') return done
    const waiting = await requests.list(principal, {})
    return { total: waiting.total + done.total, items: [...waiting.items, ...done.items] }
  }

  /** The newest `limit` entries of each reviewed form, and how many wait in all. */
  async function entriesFor(principal: Principal, limit: number) {
    const found: Array<{ entry: FormEntry; form: EntryForm }> = []
    let total = 0
    if (!entryAccess(principal).read) return { total, found }
    const entries = new FormEntryRepository(db)
    for (const form of await reviewedForms(await forms(), entries)) {
      const page = await entries.list({
        formKey: form.key,
        state: 'submitted',
        take: Math.max(1, limit),
      })
      total += page.total
      found.push(...page.items.map((entry) => ({ entry, form })))
    }
    return { total, found }
  }

  /** Something to list, before the page it falls on is known. */
  interface Found {
    key: string
    at: number
    item: () => Promise<InboxListed>
  }

  async function requestsShown(principal: Principal, show: EntryFilters['show'], limit: number) {
    const workspaces = await workspacesShown(principal, show, limit)
    return {
      total: workspaces.total,
      found: workspaces.items.map(
        (view): Found => ({
          key: view.key,
          at: Date.parse(view.sentAt),
          item: async () => workspaceItem(view),
        }),
      ),
    }
  }

  async function entriesListed(
    principal: Principal,
    query: InboxQuery,
    limit: number,
  ): Promise<{ total: number; found: Found[]; columns?: EntryColumn[] }> {
    const { sensitive } = entryAccess(principal)
    const known = await forms()
    const page = await entriesShown(db, known, query, sensitive, 0, limit)
    const failures = await decisions?.failures(page.items)
    return {
      total: page.total,
      ...(query.form && limit > 0
        ? {
            columns: await entryColumns(
              known.of(page.items[0] ?? { formKey: query.form, formAlias: query.form }),
              new FormEntryRepository(db),
              page.items.slice(query.skip),
            ),
          }
        : {}),
      found: page.items.map((entry): Found => {
        const form = known.of(entry)
        return {
          key: entry.id,
          at: entry.createDate.getTime(),
          item: async () => ({
            kind: 'entry',
            key: entry.id,
            form: { key: entry.formKey, name: form.name },
            at: entry.createDate.toISOString(),
            state: entry.state,
            reviewed: form.reviewed,
            ...(failures?.has(entry.id) ? { failed: {} } : {}),
            spam: entry.spam,
            culture: entry.culture,
            says: saysOf(entry, form),
            ...(query.form ? { values: shownAnswers(form, entry, false) } : {}),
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

  async function notApprovedListed(principal: Principal, show: EntryFilters['show']) {
    const all = await notApprovedShown(principal, show)
    return {
      total: all.length,
      found: all.map(
        (item): Found => ({ key: item.key, at: Date.parse(item.at), item: async () => item }),
      ),
    }
  }

  async function readyListed(principal: Principal, show: EntryFilters['show']) {
    const all = await readyShown(principal, show)
    return {
      total: all.length,
      found: all.map(
        (item): Found => ({ key: item.key, at: Date.parse(item.at), item: async () => item }),
      ),
    }
  }

  async function goLiveListed(
    principal: Principal,
    show: EntryFilters['show'],
    kind: InboxGoLive['kind'],
  ) {
    const all = await goLiveShown(principal, show, kind)
    return {
      total: all.length,
      found: all.map(
        (item): Found => ({ key: item.key, at: Date.parse(item.at), item: async () => item }),
      ),
    }
  }

  async function handoversListed(principal: Principal, show: EntryFilters['show']) {
    const all = await handoversShown(principal, show)
    return {
      total: all.length,
      found: all.map(
        (item): Found => ({ key: item.key, at: Date.parse(item.at), item: async () => item }),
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
        // Story 854: whoever a request involves, whatever their groups hold.
        approval:
          approvals !== undefined &&
          (hasSection(principal, 'site') ||
            ((await workspaceRequests?.()?.involves(principal)) ?? false)),
        entry: entryAccess(principal).read,
        comment: comments !== undefined && hasSection(principal, 'site'),
        translation: translations !== undefined,
        handover: hasSection(principal, 'site'),
        // Story 672: only for someone who was ever told, so nobody else meets an empty pill.
        'not-approved': (await notApprovedShown(principal, 'everything')).length > 0,
        ready: (await readyShown(principal, 'everything')).length > 0,
        'cannot-publish': (await goLiveShown(principal, 'everything', 'cannot-publish')).length > 0,
        'not-published': (await goLiveShown(principal, 'everything', 'not-published')).length > 0,
        'time-removed': (await goLiveShown(principal, 'everything', 'time-removed')).length > 0,
        request: (await askedShown(principal, 'everything')).total > 0,
      }
      const read = (kind: InboxKind, take: number, filters: InboxQuery) =>
        kind === 'approval'
          ? requestsShown(principal, query.show, take)
          : kind === 'entry'
            ? entriesListed(principal, filters, take)
            : kind === 'comment'
              ? commentsShown(principal, query.show)
              : kind === 'handover'
                ? handoversListed(principal, query.show)
                : kind === 'not-approved'
                  ? notApprovedListed(principal, query.show)
                  : kind === 'ready'
                    ? readyListed(principal, query.show)
                    : kind === 'cannot-publish' ||
                        kind === 'not-published' ||
                        kind === 'time-removed'
                      ? goLiveListed(principal, query.show, kind)
                      : kind === 'request'
                        ? askedShown(principal, query.show)
                        : translationsShown(principal, query.show)
      const plain: InboxQuery = { show: query.show, skip: 0, take: 0 }
      const counts: InboxList['counts'] = {}
      const found: Found[] = []
      let columns: EntryColumn[] | undefined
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
        if ('columns' in page) columns = page.columns as EntryColumn[]
        total += page.total
        found.push(...page.found)
      }
      found.sort((a, b) => b.at - a.at || a.key.localeCompare(b.key))
      const items: InboxListed[] = []
      for (const each of found.slice(query.skip, limit)) items.push(await each.item())
      const form = may.entry && query.kind === 'entry' ? query.form : undefined
      const languages = form ? await new FormEntryRepository(db).languages(form) : []
      const pages = form ? await entryPages(db, form, principal) : []
      return { total, counts, languages, pages, ...(columns ? { columns } : {}), items }
    },

    async waitingFor(principal, skip = 0, take = 25) {
      const workspaces = await workspacesShown(principal, 'you', 0)
      const entries = await entriesFor(principal, take === 0 ? 0 : skip + take)
      const unread = (await comments?.unread(principal)) ?? []
      const back = (await translations?.inbox(principal, 'you')) ?? []
      const handed = hasSection(principal, 'site') ? await handoversShown(principal, 'you') : []
      const passedOver = await notApprovedShown(principal, 'you')
      const ready = await readyShown(principal, 'you')
      const goLive = await goLiveShown(principal, 'you')
      const asked = await askedShown(principal, 'you')
      const total =
        workspaces.total +
        entries.total +
        unread.length +
        back.length +
        handed.length +
        passedOver.length +
        ready.length +
        goLive.length +
        asked.total
      if (take === 0) return { total, items: [] }
      const items: InboxItem[] = [
        ...workspaces.items.map(workspaceItem),
        ...(await Promise.all(back.map((each) => each.item()))),
        ...unread.map((item): InboxComment => ({ kind: 'comment', ...item })),
        ...handed,
        ...passedOver,
        ...ready,
        ...goLive,
        ...(await Promise.all(asked.found.map((each) => each.item()))),
        ...entries.found.map(
          ({ entry, form }): InboxEntry => ({
            kind: 'entry',
            key: entry.id,
            form: { key: form.key, name: form.name },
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
