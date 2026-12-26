import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import {
  releaseArg,
  releaseCall,
  releaseFields,
  releaseFlags,
  releaseNamed,
  type ShownRelease,
  sayRelease,
} from '../../support/releases.ts'
import { minute, onSite } from '../../support/workspace-commands.ts'

export default class ReleaseUnschedule extends BaseCommand {
  static override summary = "take a scheduled release's time off, so it does not go live"
  static override description =
    'By whoever may publish every workspace in it, and any administrator. Each workspace is open to change again, or approved and waiting where it was approved.'
  static override examples = ['<%= config.bin %> release unschedule "January launch"']
  static override args = { release: releaseArg }
  static override flags = {
    ...releaseFlags,
    'dry-run': Flags.boolean({ summary: 'say what it would do, changing nothing' }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      ...releaseFields,
      { name: 'wasAt', type: 'string', nullable: true, description: 'the time it had' },
      { name: 'unscheduled', type: 'boolean' },
    ],
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ReleaseUnschedule)
    return onSite(this, flags, undefined, async (site) => {
      const release = await releaseNamed(site, args.release, { toManage: true })
      const wasAt = release.goLive?.at ?? null
      if (!wasAt) this.fail('conflict', `"${release.name}" is not scheduled.`)
      if (flags['dry-run']) {
        this.say(`  ${release.name}  would not go live ${minute(wasAt as string)}`)
        this.changedNothing = true
        return { release, wasAt, unscheduled: false }
      }
      const now = await releaseCall<ShownRelease>(
        site,
        'POST',
        `releases/${release.key}/unschedule`,
      )
      sayRelease(this, now)
      return { release: now, wasAt, unscheduled: true }
    })
  }
}
