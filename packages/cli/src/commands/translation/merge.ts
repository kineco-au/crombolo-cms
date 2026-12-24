import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { acceptFlag } from '../../support/accept.ts'
import { whereField } from '../../support/site-flags.ts'
import {
  type JobDetail,
  jobArg,
  jobFlags,
  jobNamed,
  onTranslation,
  translationFlags,
} from '../../support/translation.ts'
import { goesFields, publishWorkspaces } from '../../support/workspace-commands.ts'

const NOT_IN_REVIEW = {
  sent: 'Its translation has not come back yet: `translation import` takes it.',
  done: 'This job is done: its translation was merged.',
  cancelled: 'This job was cancelled.',
} as const

export default class TranslationMerge extends BaseCommand {
  static override summary =
    'merge a job’s translation into Main: a dry run says what it would do and runs the checks'
  static override description = 'Publishes the workspace the job’s translation came back into.'
  static override examples = [
    '<%= config.bin %> translation merge /about --to fr-FR',
    '<%= config.bin %> translation merge /about --to fr-FR --yes',
    '<%= config.bin %> translation merge 3f2a… --yes',
  ]
  static override args = { job: jobArg() }
  static override flags = {
    accept: acceptFlag,
    ...translationFlags,
    ...jobFlags,
    'dry-run': Flags.boolean({ summary: 'say what it would do, changing nothing' }),
    yes: Flags.boolean({ summary: 'merge, rather than only saying what would' }),
    'accept-lossy': Flags.string({
      summary: 'a change that loses data, removes or renames, by its id or kind; repeatable',
      multiple: true,
      helpValue: '<item>',
    }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    confirmationBypassArg: '--yes',
    outputFields: [
      whereField,
      { name: 'merged', type: 'boolean' },
      { name: 'blockers', type: 'array', items: { type: 'string' } },
      { name: 'changeId', type: 'string', nullable: true },
      ...goesFields,
      {
        name: 'warnings',
        type: 'array',
        items: { type: 'string' },
        description: 'the names pages could not have, and what they are called (story 739)',
      },
    ],
    outcomes: ['conflicts_found', 'lossy_unaccepted'],
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'confirmation_required'],
  } as const

  async run() {
    const { args, flags } = await this.parse(TranslationMerge)
    return onTranslation(this, flags, async (site) => {
      const named = await jobNamed(site, args.job, flags.to)
      const job =
        named.detail ??
        (await site.json<JobDetail>('GET', `translation/jobs/${encodeURIComponent(named.id)}`))
      if (job.state !== 'review' || !job.workspace)
        throw new CliError('conflict', NOT_IN_REVIEW[job.state as keyof typeof NOT_IN_REVIEW])
      const { outcome, changedNothing, published, ...rest } = await publishWorkspaces(
        this,
        site,
        [job.workspace.key],
        flags,
      )
      if (outcome) this.outcome = outcome
      if (changedNothing) this.changedNothing = true
      return { merged: published, ...rest }
    })
  }
}
