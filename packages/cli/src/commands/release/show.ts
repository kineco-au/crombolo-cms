import { BaseCommand } from '../../base.ts'
import {
  releaseArg,
  releaseFields,
  releaseFlags,
  releaseNamed,
  sayRelease,
} from '../../support/releases.ts'
import { onSite } from '../../support/workspace-commands.ts'

export default class ReleaseShow extends BaseCommand {
  static override summary = 'a release: its workspaces, what it waits for, and each conflict'
  static override examples = ['<%= config.bin %> release show "January launch"']
  static override args = { release: releaseArg }
  static override flags = releaseFlags
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    outputFields: releaseFields,
    errors: ['usage', 'auth', 'not_found', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ReleaseShow)
    return onSite(this, flags, undefined, async (site) => {
      const release = await releaseNamed(site, args.release)
      sayRelease(this, release)
      return { release }
    })
  }
}
