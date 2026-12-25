import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import {
  conflictsField,
  dropsTimes,
  type Looked,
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
  workspacesNamed,
} from '../../support/releases.ts'
import { onSite } from '../../support/workspace-commands.ts'

export default class ReleaseAdd extends BaseCommand {
  static override summary = 'put workspaces in a release, all or none'
  static override description =
    'By whoever may publish them. Each conflict with those in it is named, and --take settles it. A scheduled release takes only what could be published with it now.'
  static override examples = [
    '<%= config.bin %> release add "January launch" "Spring sale"',
    '<%= config.bin %> release add "January launch" "Spring sale,New pricing" --take "New pricing"',
  ]
  static override args = {
    release: releaseArg,
    workspaces: Args.string({
      required: true,
      description: 'one or more, by name or key, separated by commas',
    }),
  }
  static override flags = {
    ...releaseFlags,
    take: takeFlag,
    'dry-run': Flags.boolean({ summary: 'name each conflict, changing nothing' }),
    yes: Flags.boolean({ summary: 'take off the times these workspaces were scheduled for' }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    confirmationBypassArg: '--yes',
    outputFields: [...releaseFields, { name: 'added', type: 'boolean' }, conflictsField],
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'confirmation_required'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ReleaseAdd)
    return onSite(this, flags, undefined, async (site) => {
      const { key, name } = await releaseNamed(site, args.release)
      const chosen = await workspacesNamed(site, args.workspaces)
      const path = `releases/${key}/workspaces`
      const asked = { workspaces: chosen.map((w) => w.key) }
      const looked = await releaseCall<Looked>(site, 'POST', path, { ...asked, check: true })
      const settle = takesOf(flags.take, looked.conflicts)
      dropsTimes(this, looked, flags)
      if (flags['dry-run']) {
        this.say(`  ${name}  would have ${chosen.map((w) => w.name).join(', ')} added`)
        sayConflicts(this, looked.conflicts)
        this.changedNothing = true
        return { release: null, added: false, conflicts: looked.conflicts }
      }
      const release = await releaseCall<ShownRelease>(site, 'POST', path, {
        ...asked,
        settle,
        ...(looked.times.length > 0 ? { dropTimes: true } : {}),
      })
      sayRelease(this, release)
      return { release, added: true, conflicts: release.conflicts }
    })
  }
}
