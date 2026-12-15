/**
 * What waits on a person (story 595): the page approvals at a stage they may decide, the form
 * entries they may review and the comments they have yet to read (story 583), newest first. One answer for the Inbox, the count on its tab
 * and `crombolo inbox`. docs/workflows.md, "The Inbox".
 */
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import { normaliseUuid, type SchemaForm } from '@crombolo/core'
import {
  type ApprovalAction,
  type Db,
  type FormEntry,
  FormEntryRepository,
  UserRepository,
} from '@crombolo/data'
import type { Approvals, RequestView } from './approvals.ts'
import { entryAccess } from './form-entries-api.ts'
import { reviewed } from './form-entries-routes.ts'
import type { PageComments, UnreadView } from './page-comments.ts'

/** The event a signed-in back office hears when what waits on people changes. */
export const INBOX_CHANGED_EVENT = {
  eventSource: 'Crombolo:Inbox',
  eventType: 'Changed',
  key: '00000000-0000-0000-0000-000000000000',
} as const

/** The capability a site offers `inbox` under, over the remote protocol. */
export const INBOX = 'inbox'

export interface InboxApproval {
  kind: 'approval'
  key: string
  page: { key: string; name: string; variant: string }
  action: ApprovalAction
  schedule: RequestView['schedule']
  workflow: { alias: string; name: string }
  /** The names of the stages it waits at. */
  stages: string[]
  sentBy: { key: string; name: string }
  at: string
}

export interface InboxEntry {
  kind: 'entry'
  key: string
  form: { key: string; name: string }
  at: string
}

/** A comment that mentions them, or answers a thread they wrote in, until it is read (story 583). */
export interface InboxComment extends UnreadView {
  kind: 'comment'
}

export type InboxItem = InboxApproval | InboxEntry | InboxComment

export interface InboxPage {
  total: number
  items: InboxItem[]
}

export interface InboxOptions {
  db: Db
  approvals?: Approvals
  comments?: Pick<PageComments, 'unread'>
  forms(): readonly SchemaForm[]
}

export interface Inbox {
  /** A page of what waits on this person, with how much waits in all; `take` 0 only counts. */
  waitingFor(principal: Principal, skip?: number, take?: number): Promise<InboxPage>
}

export function createInbox({ db, approvals, comments, forms }: InboxOptions): Inbox {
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
        sentBy: {
          key: view.requestedBy,
          name: names.get(normaliseUuid(view.requestedBy)) ?? view.requestedBy,
        },
        at: view.requestedAt,
      }
    })
  }

  return {
    async waitingFor(principal, skip = 0, take = 25) {
      const requests = await approvalsFor(principal)
      const entries = await entriesFor(principal, take === 0 ? 0 : skip + take)
      const unread = (await comments?.unread(principal)) ?? []
      const total = requests.length + entries.total + unread.length
      if (take === 0) return { total, items: [] }
      const items: InboxItem[] = [
        ...(await named(requests)),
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

/** The page of the inbox a query asks for, or undefined when it is not whole numbers in range. */
export function inboxPageOf(query: URLSearchParams): { skip: number; take: number } | undefined {
  const skip = Number(query.get('skip') ?? 0)
  const take = Number(query.get('take') ?? 25)
  return Number.isInteger(skip) && skip >= 0 && Number.isInteger(take) && take >= 0 && take <= 100
    ? { skip, take }
    : undefined
}
