import { UserGroupRepository, UserRepository } from '@crombolo/data'
import { groupToRemove, refuseGroupWhereLocked } from '@crombolo/server'
import { Args, Flags } from '@oclif/core'
import { sayEdited } from '../../../support/hosted-groups.ts'
import { rehearseGroupChange } from '../../../support/people.ts'
import { profileFlags } from '../../../support/remote.ts'
import {
  decided,
  groupEdit,
  groupsHere,
  moveUsersAndRemove,
  siteDefinitions,
} from '../../../support/site-definitions.ts'
import { commitDefinitionEditUnnamed, editSpec } from '../../../support/type-edit.ts'
import { onHostedGroups, refuseNoApply, UserCommand } from '../../../support/users.ts'

/** A user group taken out of the site (story 251); refused while users are in it, unless they move. */
export default class UsersGroupsRemove extends UserCommand {
  static override summary = 'remove a user group, moving its users to another'
  static override description =
    "Refused while users are in it, unless --move-users-to names the group they go to. A group made in the back office is refused: `crombolo users groups export <alias>` makes it one of the site's first. With --profile it is removed from a hosted site, at once."
  static override examples = [
    '<%= config.bin %> users groups remove reviewers --move-users-to editors',
    '<%= config.bin %> users groups remove reviewers --move-users-to editors --profile live',
  ]
  static override args = {
    alias: Args.string({ required: true, description: "the group's alias" }),
  }
  static override flags = {
    'move-users-to': Flags.string({ summary: 'the group its users move to', helpValue: '<group>' }),
    'new-owner': Flags.string({
      summary: 'who takes the open workspaces of its people the move takes rights from',
      helpValue: '<user>',
    }),
    'dry-run': Flags.boolean({ summary: 'say what would change, and change nothing' }),
    'no-apply': Flags.boolean({ summary: 'change it, and leave the database as it is' }),
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = 'users' as const
  static override adminOnly = true
  static override spec = editSpec

  async run() {
    const { args, flags } = await this.parse(UsersGroupsRemove)
    const target = flags['move-users-to']
    const gone = (group: { name: string; alias: string }, users: number) => [
      `The user group "${group.name}" (${group.alias}) is removed${users > 0 ? `, its ${users} user(s) moving to ${target}` : ''}.`,
    ]
    const onSite = await onHostedGroups(flags, async (groups, site) => {
      refuseNoApply(flags)
      const dryRun = flags['dry-run']
      const removed = await groups.remove(args.alias, {
        dryRun,
        moveUsersTo: target,
        newOwner: flags['new-owner'],
      })
      this.noted(site, removed.key ?? '', !dryRun)
      return sayEdited(this, removed, gone(removed, removed.users), dryRun)
    })
    if (onSite) return onSite
    const { config, loaded } = await siteDefinitions()
    refuseGroupWhereLocked(config)
    const here = await groupsHere(config, loaded)
    const { group, users } = decided(() => groupToRemove(here, args.alias, target))
    // Story 682: what its people may do in the group they move to is asked first.
    if (users > 0 && target && !flags['dry-run'] && !flags['no-apply'])
      await rehearseGroupChange(
        config,
        group.alias,
        async (tx, now) => {
          const to = await new UserGroupRepository(tx).byAlias(target)
          const people = new UserRepository(tx)
          const keys = (await people.all())
            .filter((u) => u.groupKeys.includes(now.key))
            .map((u) => u.key)
          if (to) await people.addToGroup(to.key, keys)
          await people.removeFromGroup(now.key, keys)
        },
        flags['new-owner'],
      )
    const outcome = await commitDefinitionEditUnnamed(
      this,
      {
        config,
        alias: group.alias,
        ...groupEdit(config, loaded, group.alias, group, null),
      },
      gone(group, users),
      flags,
    )
    // A sync never deletes a group, so this does, once its users have moved.
    if (outcome.applied) await moveUsersAndRemove(config, group.alias, target)
    return outcome
  }
}
