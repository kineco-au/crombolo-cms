import { Args } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import {
  releaseArg,
  releaseCall,
  releaseFields,
  releaseFlags,
  releaseNamed,
  type ShownRelease,
} from '../../support/releases.ts'
import { onSite } from '../../support/workspace-commands.ts'

export default class ReleaseRename extends BaseCommand {
  static override summary = 'rename a release'
  static override examples = ['<%= config.bin %> release rename "January launch" "Early launch"']
  static override args = {
    release: releaseArg,
    name: Args.string({ required: true, description: 'its new name' }),
  }
  static override flags = releaseFlags
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: releaseFields,
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ReleaseRename)
    return onSite(this, flags, undefined, async (site) => {
      const { key, name } = await releaseNamed(site, args.release, { toManage: true })
      const release = await releaseCall<ShownRelease>(site, 'PATCH', `releases/${key}`, {
        name: args.name,
      })
      this.say(`  ${name}  now ${release.name}`)
      return { release }
    })
  }
}
