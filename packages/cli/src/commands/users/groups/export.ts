import { groupToExport } from '@crombolo/server'
import { Args, Flags } from '@oclif/core'
import { sayEdited } from '../../../support/hosted-groups.ts'
import { profileFlags } from '../../../support/remote.ts'
import {
  decided,
  groupEdit,
  groupsHere,
  siteDefinitions,
} from '../../../support/site-definitions.ts'
import { commitDefinitionEditUnnamed, editSpec } from '../../../support/type-edit.ts'
import { onHostedGroups, refuseNoApply, UserCommand } from '../../../support/users.ts'

/** A group made in the back office, made one of the site's own (story 251). */
export default class UsersGroupsExport extends UserCommand {
  static override summary = "make a group made in the back office one of the site's own"
  static override description =
    "Its sections, permissions and languages go with the site from then on, and the `users groups` commands change it. Who is in it, and where it starts in the tree, stay with each environment. With --profile it becomes one of a hosted site's, at once."
  static override examples = [
    '<%= config.bin %> users groups export reviewers',
    '<%= config.bin %> users groups export reviewers --profile live',
  ]
  static override args = {
    alias: Args.string({ required: true, description: "the group's alias" }),
  }
  static override flags = {
    'dry-run': Flags.boolean({ summary: 'say what would change, and change nothing' }),
    'no-apply': Flags.boolean({
      summary: 'change it, and leave applying it to `crombolo types sync`',
    }),
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = 'users' as const
  static override spec = editSpec

  async run() {
    const { args, flags } = await this.parse(UsersGroupsExport)
    const becomes = (group: { name: string; alias: string }) => [
      `The user group "${group.name}" (${group.alias}) becomes one of the site's own.`,
    ]
    const onSite = await onHostedGroups(flags, async (groups, site) => {
      refuseNoApply(flags)
      const dryRun = flags['dry-run']
      const edited = await groups.export(args.alias, { dryRun })
      this.noted(site, edited.key ?? '', !dryRun)
      return sayEdited(this, edited, becomes(edited), dryRun)
    })
    if (onSite) return onSite
    const { config, loaded } = await siteDefinitions()
    const here = await groupsHere(config, loaded)
    const group = decided(() => groupToExport(here, args.alias))
    return commitDefinitionEditUnnamed(
      this,
      {
        config,
        alias: group.alias,
        ...groupEdit(config, loaded, group.alias, undefined, group),
      },
      becomes(group),
      flags,
    )
  }
}
