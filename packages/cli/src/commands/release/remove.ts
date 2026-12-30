import { Args, Flags } from '@oclif/core'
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
import { workspaceNamed } from '../../support/work-site.ts'
import { minute, onSite } from '../../support/workspace-commands.ts'

export default class ReleaseRemove extends BaseCommand {
  static override summary = 'take a workspace out of a release, leaving the rest as they are'
  static override description =
    'By whoever may publish it. It is as it was before, and can be published alone. The rest of a scheduled release stay scheduled.'
  static override examples = ['<%= config.bin %> release remove "January launch" "New pricing"']
  static override args = {
    release: releaseArg,
    workspace: Args.string({ required: true, description: 'the workspace, by its name or key' }),
  }
  static override flags = {
    ...releaseFlags,
    'dry-run': Flags.boolean({ summary: 'say what it would do, changing nothing' }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [...releaseFields, { name: 'removed', type: 'boolean' }],
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ReleaseRemove)
    return onSite(this, flags, undefined, async (site) => {
      const release = await releaseNamed(site, args.release)
      const workspace = await workspaceNamed(site, args.workspace, { changes: true })
      if (!release.workspaces.some((w) => w.key === workspace.key))
        this.fail('not_found', `"${workspace.name}" is not in "${release.name}".`)
      if (flags['dry-run']) {
        this.say(`  ${workspace.name}  would be taken out of ${release.name}`)
        this.changedNothing = true
        return { release, removed: false }
      }
      const left = await releaseCall<ShownRelease>(
        site,
        'DELETE',
        `releases/${release.key}/workspaces/${workspace.key}`,
      )
      if (left.goLive && left.workspaces.length > 0)
        this.say(
          `  ${left.workspaces.length} workspace${left.workspaces.length === 1 ? ' stays' : 's stay'} scheduled for ${minute(left.goLive.at)}`,
        )
      sayRelease(this, left)
      return { release: left, removed: true }
    })
  }
}
