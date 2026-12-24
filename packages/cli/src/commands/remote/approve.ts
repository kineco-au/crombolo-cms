import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { chooseSite } from '../../profiles/choose.ts'
import type { Job } from '../../remote/client.ts'
import { acceptFlag } from '../../support/accept.ts'
import { connectSite, hostedFlags } from '../../support/remote.ts'

/** Approves a push held for approval (story 240). */
export default class RemoteApprove extends BaseCommand {
  static override summary = 'approve a push that waits for approval'
  static override description =
    'Someone with the protected-push permission decides a push that waits for approval, never their own; it needs a sign-in as yourself, never a command-line token or CI. --comment is kept with the push, which `remote job` shows.'
  static override examples = [
    '<%= config.bin %> remote approve 3f2a… --comment "Checked the release notes"',
  ]
  static override args = {
    id: Args.string({ required: true, description: 'the job id the push printed' }),
  }
  static override flags = {
    accept: acceptFlag,
    ...hostedFlags,
    comment: Flags.string({ summary: 'what you say with it', helpValue: '<text>' }),
  }
  static override access = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'id', type: 'string' },
      { name: 'state', type: 'string' },
      { name: 'environment', type: 'string' },
      { name: 'decisionComment', type: 'string', nullable: true },
    ],
    errors: ['usage', 'not_found', 'auth', 'conflict', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(RemoteApprove)
    // The remote audits the decision.
    this.auditedElsewhere = true
    const { client } = await connectSite(chooseSite(flags, { mayDefault: true }))
    const job = await client.post<Job>(`jobs/${encodeURIComponent(args.id)}/approve`, {
      ...(flags.comment ? { comment: flags.comment } : {}),
    })
    this.say(`  push ${job.state}${job.decisionComment ? `: ${job.decisionComment}` : ''}`)
    return {
      id: job.id,
      state: job.state,
      environment: job.environment,
      decisionComment: job.decisionComment ?? null,
    }
  }
}
