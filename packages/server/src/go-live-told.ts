/**
 * Story 788: whoever scheduled a workspace, or (story 790) a release, told that something stands in its way, or that it was
 * not published at its time: in the Inbox, and by e-mail where the site sends it.
 * docs/workspaces.md, "Scheduled".
 */
import { ApprovalNoticeRepository, type Db } from '@crombolo/data'
import { describeTime } from './approvals.ts'
import { emailReady } from './email.ts'
import type { TellOptions } from './without-approval.ts'
import type { GoLiveTold } from './workspace-go-live.ts'

/** What they are told, its time in UTC as an e-mail has nobody's own. Pure. */
export const goLiveWords = (told: Pick<GoLiveTold, 'kind' | 'at' | 'reason'>, name: string) =>
  `${name} ${told.kind === 'cannot-publish' ? 'can’t be published' : 'was not published at'} ${describeTime(told.at)}: ${told.reason}`

export async function tellGoLive(db: Db, options: TellOptions, told: GoLiveTold): Promise<void> {
  const fresh = await new ApprovalNoticeRepository(db).tell([told.to.key], {
    kind: told.kind,
    subject: {
      kind: told.workspace.release ? 'release' : 'workspace',
      key: told.workspace.key,
      name: told.workspace.name,
    },
    workflows: [],
    reason: told.reason,
    by: told.to,
    goLiveAt: told.at,
  })
  if (fresh.length === 0 || !emailReady(options.email)) return
  const person = await db.q
    .selectFrom('user_account')
    .select('email')
    .where('key', '=', told.to.key)
    .where('kind', '=', 0)
    .where('is_approved', '=', db.dialect.boolValue(true) as boolean)
    .where('is_locked_out', '=', db.dialect.boolValue(false) as boolean)
    .executeTakeFirst()
  if (!person?.email) return
  const words = goLiveWords(told, told.workspace.name)
  const link = options.backOfficeUrl
    ? `\n\n${options.backOfficeUrl}/section/${told.workspace.release ? `releases?release=${told.workspace.key}` : `content/workspaces?workspace=${told.workspace.key}`}`
    : ''
  await options.email.send({
    to: [{ email: String(person.email) }],
    subject: words,
    text: `${words}.${link}`,
  })
}
