import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import {
  releaseArg,
  releaseCall,
  releaseFields,
  releaseFlags,
  releaseNamed,
} from '../../support/releases.ts'
import { onSite } from '../../support/workspace-commands.ts'

export default class ReleaseDelete extends BaseCommand {
  static override summary = 'delete a release, leaving its workspaces as they are'
  static override examples = ['<%= config.bin %> release delete "January launch" --yes']
  static override args = { release: releaseArg }
  static override flags = {
    ...releaseFlags,
    'dry-run': Flags.boolean({ summary: 'say what it would do, changing nothing' }),
    yes: Flags.boolean({ summary: 'delete it, rather than only saying what would happen' }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    confirmationBypassArg: '--yes',
    outputFields: [...releaseFields, { name: 'deleted', type: 'boolean' }],
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'confirmation_required'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ReleaseDelete)
    return onSite(this, flags, undefined, async (site) => {
      const release = await releaseNamed(site, args.release, { toManage: true })
      if (flags['dry-run']) {
        this.say(`  ${release.name}  would be deleted`)
        this.changedNothing = true
        return { release, deleted: false }
      }
      if (!flags.yes)
        this.fail('confirmation_required', `--yes deletes the release "${release.name}".`)
      await releaseCall(site, 'DELETE', `releases/${release.key}`)
      this.say(`  ${release.name}  deleted`)
      return { release, deleted: true }
    })
  }
}
