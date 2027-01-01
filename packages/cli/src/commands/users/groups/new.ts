import { groupToMake, refuseGroupWhereLocked } from '@crombolo/server'
import { Args, Flags } from '@oclif/core'
import { sayEdited } from '../../../support/hosted-groups.ts'
import { permissionVerbs, sectionNames } from '../../../support/names.ts'
import { profileFlags } from '../../../support/remote.ts'
import {
  decided,
  groupEdit,
  groupsHere,
  siteDefinitions,
} from '../../../support/site-definitions.ts'
import { commitDefinitionEditUnnamed } from '../../../support/type-edit.ts'
import {
  groupEditSpec,
  onHostedGroups,
  placeChangeOf,
  placeFlags,
  placeLines,
  placesAnything,
  refuseNoApply,
  refuseUnapplied,
  UserCommand,
  withUsers,
} from '../../../support/users.ts'

/** A user group of the site's own (story 251). */
export default class UsersGroupsNew extends UserCommand {
  static override summary = "add a user group of the site's own"
  static override description =
    "It travels with the site. Who is in it, where in the tree it starts and who owns it are kept with each environment's database: the start node and owner flags set them here once the group is applied. With --profile it is made on a hosted site, at once."
  static override examples = [
    '<%= config.bin %> users groups new reviewers --name Reviewers --section site --permission pages:read --language all',
    '<%= config.bin %> users groups new bloggers --name Bloggers --section site --start-at /Home/Blog --owner editor',
    '<%= config.bin %> users groups new reviewers --name Reviewers --section site --profile live',
  ]
  static override args = {
    alias: Args.string({ required: true, description: "the group's alias" }),
  }
  static override flags = {
    name: Flags.string({ summary: 'its name', helpValue: '<name>', required: true }),
    description: Flags.string({ summary: 'its description', helpValue: '<text>' }),
    icon: Flags.string({ summary: 'its icon', helpValue: '<icon>' }),
    section: Flags.string({
      summary: 'a section it may open; give each',
      helpValue: '<section>',
      multiple: true,
    }),
    permission: Flags.string({
      summary: 'a permission it holds; give each',
      helpValue: '<permission>',
      multiple: true,
    }),
    language: Flags.string({
      summary: 'a language it may edit, or all; give each',
      helpValue: '<iso|all>',
      multiple: true,
    }),
    ...placeFlags,
    'dry-run': Flags.boolean({ summary: 'say what would change, and change nothing' }),
    'no-apply': Flags.boolean({
      summary: 'change it, and leave applying it to `crombolo types sync`',
    }),
    ...profileFlags,
  }
  static override audit = {
    category: 'permission',
    action: 'Save',
    entityType: 'UserGroup',
  } as const
  static override access = 'site' as const
  static override section = 'users' as const
  static override adminOnly = true
  static override spec = groupEditSpec

  async run() {
    const { args, flags } = await this.parse(UsersGroupsNew)
    const place = placeChangeOf(flags)
    const languages = flags.language ?? []
    const asked = {
      alias: args.alias,
      name: flags.name,
      ...(flags.description ? { description: flags.description } : {}),
      ...(flags.icon ? { icon: flags.icon } : {}),
      sections: sectionNames(this, flags.section) ?? [],
      permissions: permissionVerbs(flags.permission) ?? [],
      languages: languages.includes('all') ? ('all' as const) : languages,
    }
    const change = [
      `The user group "${flags.name}" (${args.alias}) is added.`,
      ...placeLines(place),
    ]
    const onSite = await onHostedGroups(flags, async (groups, site) => {
      refuseNoApply(flags)
      const dryRun = flags['dry-run']
      const made = await groups.make(asked, place, { dryRun })
      this.noted(site, made.key ?? '', !dryRun)
      return { ...sayEdited(this, made, change, dryRun), placed: made.group }
    })
    if (onSite) return onSite
    refuseUnapplied(place, flags)
    const { config, loaded } = await siteDefinitions()
    refuseGroupWhereLocked(config)
    const here = await groupsHere(config, loaded)
    const group = decided(() => groupToMake(here, asked))
    const outcome = await commitDefinitionEditUnnamed(
      this,
      {
        config,
        alias: args.alias,
        ...groupEdit(config, loaded, args.alias, undefined, group),
      },
      change,
      flags,
    )
    this.changedNothing = true
    if (!outcome.applied || !placesAnything(place)) return { ...outcome, placed: null }
    // Kept with the database, so set once the group is there (story 356).
    return withUsers({}, async (site) => {
      const placed = await site.placeGroup(args.alias, place, false)
      this.noted(site, placed.group.key, placed.changed.length > 0)
      return { ...outcome, placed: placed.group }
    })
  }
}
