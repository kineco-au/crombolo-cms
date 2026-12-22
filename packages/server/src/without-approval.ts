/**
 * Story 672: an administrator publishes without approval, with a reason. Who may, in the
 * site's words, and the approvers each workflow passed over told once, in their Inbox and
 * by e-mail where the site sends it. docs/workflows.md, "Publishing without approval".
 */
import { normaliseUuid, type SchemaWorkflow } from '@crombolo/core'
import { type ApprovalNoticeInput, ApprovalNoticeRepository, type Db } from '@crombolo/data'
import { type EmailPort, emailReady } from './email.ts'

/** Why someone may not publish without approval, in the site's words. */
export const WITHOUT_APPROVAL_WORDS = {
  off: 'Publishing without approval is turned off on this site.',
  notAdmin: 'Only an administrator publishes without approval.',
  noReason: 'Give a reason to publish without approval.',
  ci: 'CI never publishes without approval.',
  apiClient: 'An API client never publishes without approval.',
  exchanged: 'A sign-in through a provider never publishes without approval.',
} as const

/** Who asks, as far as publishing without approval needs to know them. */
export interface WithoutApprovalPrincipal {
  id: string
  isAdmin: boolean
  ci?: unknown
  viaExchange?: unknown
}

/**
 * Why this person may not publish without approval, or undefined where they may: the site
 * allows it, they are an administrator signed in as themselves (not CI, an API client or a
 * sign-in through a provider), and they gave a reason. Pure; `reason` undefined leaves the
 * reason out, for asking only whether it would be offered.
 */
export function withoutApprovalRefusal(
  principal: WithoutApprovalPrincipal | undefined,
  asked: { on: boolean; apiUser: boolean; reason?: string },
): string | undefined {
  if (!asked.on) return WITHOUT_APPROVAL_WORDS.off
  if (principal?.ci) return WITHOUT_APPROVAL_WORDS.ci
  if (asked.apiUser) return WITHOUT_APPROVAL_WORDS.apiClient
  if (principal?.viaExchange) return WITHOUT_APPROVAL_WORDS.exchanged
  if (!principal?.isAdmin) return WITHOUT_APPROVAL_WORDS.notAdmin
  if (asked.reason !== undefined && asked.reason.trim() === '')
    return WITHOUT_APPROVAL_WORDS.noReason
  return undefined
}

/** Whether this account is an API client's rather than a person's. */
export async function isApiUser(db: Db, key: string): Promise<boolean> {
  const row = await db.q
    .selectFrom('user_account')
    .select('kind')
    .where('key', '=', normaliseUuid(key))
    .executeTakeFirst()
  return row !== undefined && Number(row.kind) !== 0
}

/** `withoutApprovalRefusal`, with whether the account is an API client's read from the site. */
export async function withoutApprovalRefused(
  db: Db,
  principal: WithoutApprovalPrincipal | undefined,
  on: boolean,
  reason?: string,
): Promise<string | undefined> {
  const apiUser = principal ? await isApiUser(db, principal.id) : false
  return withoutApprovalRefusal(principal, {
    on,
    apiUser,
    ...(reason !== undefined ? { reason } : {}),
  })
}

/**
 * Story 716: whether this person keeps a covered page's draft in Main with a plain *Save*: an
 * administrator signed in for themselves, as publishing without approval asks, whatever the
 * site's setting for that, since a draft publishes nothing.
 */
export async function mayDraftInMain(
  db: Db,
  principal: WithoutApprovalPrincipal | undefined,
): Promise<boolean> {
  return (await withoutApprovalRefused(db, principal, true)) === undefined
}

/**
 * The people who approve any stage of these workflows now: enabled, not locked, not a
 * service account, and not `except`, who went ahead.
 */
export async function approversOf(
  db: Db,
  workflows: readonly SchemaWorkflow[],
  except?: string,
): Promise<Array<{ key: string; email: string }>> {
  const aliases = [
    ...new Set(workflows.flatMap((w) => w.stages.flatMap((stage) => stage.approvers))),
  ]
  if (aliases.length === 0) return []
  let query = db.q
    .selectFrom('user_account as u')
    .innerJoin('user_group_member as m', 'm.user_id', 'u.id')
    .innerJoin('user_group as g', 'g.id', 'm.user_group_id')
    .select(['u.key', 'u.email'])
    .distinct()
    .where('g.alias', 'in', aliases)
    .where('u.kind', '=', 0)
    .where('u.is_approved', '=', db.dialect.boolValue(true) as boolean)
    .where('u.is_locked_out', '=', db.dialect.boolValue(false) as boolean)
  if (except) query = query.where('u.key', '!=', normaliseUuid(except))
  return (await query.execute()).map((row) => ({
    key: normaliseUuid(String(row.key)),
    email: String(row.email ?? ''),
  }))
}

/** Where telling approvers e-mails them, and where its link points. */
export interface TellOptions {
  email?: EmailPort
  /** The back office's address, e.g. `https://site.example/crombolo`. */
  backOfficeUrl?: string
}

/** What was published without approval, as the approvers are told it. */
export interface Told extends Omit<ApprovalNoticeInput, 'workflows'> {
  workflows: readonly SchemaWorkflow[]
}

/** "Legal" and "Brand", for a list of names. Pure. */
const listed = (names: readonly string[]) =>
  names.length <= 1
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`

/** The e-mail's subject and text. Pure. */
export function toldWords(told: Omit<Told, 'workflows'> & { workflows: readonly string[] }) {
  const what =
    told.subject.kind === 'workspace'
      ? 'merged'
      : told.subject.kind === 'item'
        ? 'changed'
        : 'published'
  return {
    subject: `Not approved: ${told.subject.name}`,
    text: `${told.by.name} ${what} "${told.subject.name}" without the approval of ${listed(told.workflows.map((w) => `"${w}"`))}.\n\nReason: ${told.reason}`,
  }
}

/**
 * Each approver of these workflows told once: in their Inbox, and by e-mail where the site
 * sends it. Someone already told the same thing, unread, is not told again.
 */
export async function tellApprovers(db: Db, options: TellOptions, told: Told): Promise<void> {
  const people = await approversOf(db, told.workflows, told.by.key)
  if (people.length === 0) return
  const names = told.workflows.map((w) => w.name)
  const fresh = new Set(
    await new ApprovalNoticeRepository(db).tell(
      people.map((p) => p.key),
      { subject: told.subject, workflows: names, reason: told.reason, by: told.by },
    ),
  )
  const emails = people.filter((p) => fresh.has(p.key) && p.email).map((p) => p.email)
  if (emails.length === 0 || !emailReady(options.email)) return
  const words = toldWords({ ...told, workflows: names })
  const link =
    !options.backOfficeUrl || told.subject.kind === 'item'
      ? ''
      : told.subject.kind === 'workspace'
        ? `\n\n${options.backOfficeUrl}/section/content/workspaces?workspace=${told.subject.key}`
        : `\n\n${options.backOfficeUrl}/section/content/workspace/document/edit/${told.subject.key}`
  await options.email.send({
    to: emails.map((email) => ({ email })),
    subject: words.subject,
    text: `${words.text}${link}`,
  })
}
