import { Args } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { dropped } from '../../support/jobs.ts'
import { profileFlags } from '../../support/remote.ts'

/** A background job, or a form's handler, that waits taken out of the queue (story 751). */
export default class JobsDrop extends BaseCommand {
  static override summary = 'take a waiting background job out of the queue, so that it never runs'
  static override description =
    "A form's handler still waiting is dropped the same way, with the answers it held: `crombolo upgrade check` names each. Only one that waits can be dropped, not one that is running or has run. The audit log records who dropped it."
  static override examples = ['<%= config.bin %> jobs drop 1a2b3c4d --profile production']
  static override args = {
    id: Args.string({
      required: true,
      description: 'its id, or at least the first 8 characters of it',
    }),
  }
  static override flags = { ...profileFlags }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'id', type: 'string' },
      {
        name: 'owner',
        type: 'string',
        description: '`site`, a bundle’s id, or `form` for a form’s handler',
      },
      { name: 'name', type: 'string' },
    ],
    errors: ['not_found', 'conflict', 'refused', 'usage', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(JobsDrop)
    const done = await dropped(flags, args.id)
    this.say(`${done.name} is dropped and will not run.`)
    return done
  }
}
