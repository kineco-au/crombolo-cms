import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import {
  releaseArg,
  releaseCall,
  releaseFields,
  releaseFlags,
  releaseNamed,
  type ShownRelease,
  sayConflicts,
  sayRelease,
  takeFlag,
  takesOf,
} from '../../support/releases.ts'
import { onSite } from '../../support/workspace-commands.ts'

export default class ReleaseSettle extends BaseCommand {
  static override summary = 'settle the conflicts between the workspaces of a release'
  static override description =
    'The value taken is written into the other workspace, which needs approval again if it was approved. It needs the right to change that workspace. Without --take it names each conflict.'
  static override examples = [
    '<%= config.bin %> release settle "January launch" --take "New pricing"',
    '<%= config.bin %> release settle "January launch" --take 1f0c2a9be4d35c77="Spring sale"',
  ]
  static override args = { release: releaseArg }
  static override flags = {
    ...releaseFlags,
    take: takeFlag,
    'dry-run': Flags.boolean({ summary: 'name each conflict, changing nothing' }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      ...releaseFields,
      { name: 'settled', type: 'integer', description: 'how many conflicts it settled' },
    ],
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ReleaseSettle)
    return onSite(this, flags, undefined, async (site) => {
      const release = await releaseNamed(site, args.release)
      if (release.conflicts.length === 0) {
        this.say('  no conflicts')
        this.changedNothing = true
        return { release, settled: 0 }
      }
      const settle = takesOf(flags.take, release.conflicts)
      if (flags['dry-run'] || !flags.take) {
        sayConflicts(this, release.conflicts)
        this.changedNothing = true
        return { release, settled: 0 }
      }
      const now = await releaseCall<ShownRelease>(site, 'POST', `releases/${release.key}/settle`, {
        settle,
      })
      sayRelease(this, now)
      return { release: now, settled: release.conflicts.length - now.conflicts.length }
    })
  }
}
