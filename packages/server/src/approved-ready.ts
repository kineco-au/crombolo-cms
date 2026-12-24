/**
 * Story 787: a workspace approved and waiting to be merged, told to its sender and to whoever
 * held it: in the Inbox, and by e-mail where the site sends it. docs/workflows.md, "Held once
 * approved".
 */
import { normaliseUuid } from '@crombolo/core'
import { ApprovalNoticeRepository, type Db } from '@crombolo/data'
import { emailReady } from './email.ts'
import type { TellOptions } from './without-approval.ts'

export interface ReadyToMerge {
  workspace: { key: string; name: string }
  /** The workflows that approved it, by name. */
  workflows: readonly string[]
  /** Its sender and whoever held it, by key; one who is both is told once. */
  to: readonly string[]
  /** Who gave the last approval. */
  by: { key: string; name: string }
}

/** What each is told. Pure. */
export const readyWords = (name: string): string => `${name} is approved and ready to publish`

export async function tellReady(db: Db, options: TellOptions, ready: ReadyToMerge): Promise<void> {
  const to = [...new Set(ready.to.map(normaliseUuid))]
  const fresh = await new ApprovalNoticeRepository(db).tell(to, {
    kind: 'ready',
    subject: { kind: 'workspace', ...ready.workspace },
    workflows: ready.workflows,
    reason: '',
    by: ready.by,
  })
  if (fresh.length === 0 || !emailReady(options.email)) return
  const people = await db.q
    .selectFrom('user_account')
    .select('email')
    .where('key', 'in', fresh)
    .where('kind', '=', 0)
    .where('is_approved', '=', db.dialect.boolValue(true) as boolean)
    .where('is_locked_out', '=', db.dialect.boolValue(false) as boolean)
    .execute()
  const words = readyWords(ready.workspace.name)
  const link = options.backOfficeUrl
    ? `\n\n${options.backOfficeUrl}/section/content/workspaces?workspace=${ready.workspace.key}`
    : ''
  for (const { email } of people)
    if (email)
      await options.email.send({
        to: [{ email: String(email) }],
        subject: words,
        text: `${words}.${link}`,
      })
}
