import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import {
  conflictsField,
  dropsTimes,
  type Looked,
  needsReleases,
  releaseCall,
  releaseFields,
  releaseFlags,
  type ShownRelease,
  sayConflicts,
  sayRelease,
  takeFlag,
  takesOf,
  workspacesNamed,
} from '../../support/releases.ts'
import { onSite } from '../../support/workspace-commands.ts'

export default class ReleaseNew extends BaseCommand {
  static override summary = 'make a release: workspaces that go live together'
  static override description =
    'With --add it is made with those workspaces, or not at all. Each conflict between them is named, and --take settles it; one left waits to be settled. A workspace is in one release at a time, and is not published alone while it is in it.'
  static override examples = [
    '<%= config.bin %> release new "January launch"',
    '<%= config.bin %> release new "January launch" --add "Spring sale,New pricing"',
    '<%= config.bin %> release new "January launch" --add "Spring sale,New pricing" --take "New pricing"',
  ]
  static override args = {
    name: Args.string({ required: true, description: 'what to call it' }),
  }
  static override flags = {
    ...releaseFlags,
    add: Flags.string({
      summary: 'the workspaces in it, by name or key, separated by commas',
      helpValue: '<workspaces>',
    }),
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
    outputFields: [...releaseFields, { name: 'made', type: 'boolean' }, conflictsField],
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'confirmation_required'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ReleaseNew)
    return onSite(this, flags, undefined, async (site) => {
      needsReleases(site)
      const chosen = flags.add === undefined ? [] : await workspacesNamed(site, flags.add)
      const asked = { name: args.name, workspaces: chosen.map((w) => w.key) }
      const looked = await releaseCall<Looked>(site, 'POST', 'releases', { ...asked, check: true })
      const settle = takesOf(flags.take, looked.conflicts)
      dropsTimes(this, looked, flags)
      if (flags['dry-run']) {
        this.say(
          `  ${args.name}  would be made${chosen.length > 0 ? ` with ${chosen.map((w) => w.name).join(', ')}` : ''}`,
        )
        sayConflicts(this, looked.conflicts)
        this.changedNothing = true
        return { release: null, made: false, conflicts: looked.conflicts }
      }
      const release = await releaseCall<ShownRelease>(site, 'POST', 'releases', {
        ...asked,
        settle,
        ...(looked.times.length > 0 ? { dropTimes: true } : {}),
      })
      sayRelease(this, release)
      return { release, made: true, conflicts: release.conflicts }
    })
  }
}
