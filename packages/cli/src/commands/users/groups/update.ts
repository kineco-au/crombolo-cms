import { droppedArea, sectionAppAlias } from '@crombolo/core'
import { UserGroupRepository } from '@crombolo/data'
import {
  type GroupPlaceChange,
  type GroupPlaced,
  groupToChange,
  placesKept,
  refuseGroupWhereLocked,
} from '@crombolo/server'
import { Args, Flags } from '@oclif/core'
import { CliError } from '../../../errors.ts'
import { hostedOrHere } from '../../../profiles/choose.ts'
import { type HostedGroups, sayEdited } from '../../../support/hosted-groups.ts'
import { permissionVerbs, sectionNames } from '../../../support/names.ts'
import { rehearseGroupChange } from '../../../support/people.ts'
import { profileFlags } from '../../../support/remote.ts'
import {
  decided,
  groupEdit,
  groupsHere,
  siteDefinitions,
} from '../../../support/site-definitions.ts'
import { commitDefinitionEditUnnamed, type EditOutcome } from '../../../support/type-edit.ts'
import {
  groupEditSpec,
  placeChangeOf,
  placeFlags,
  placeLines,
  placesAnything,
  refuseNoApply,
  refuseUnapplied,
  UserCommand,
  type UserSite,
  withUsers,
} from '../../../support/users.ts'

const many = (summary: string, helpValue: string) =>
  Flags.string({ summary, helpValue, multiple: true })

const stillASection = (name: string) => droppedArea(name) === undefined

const FILE_FLAGS = [
  'name',
  'description',
  'icon',
  'section',
  'remove-section',
  'permission',
  'remove-permission',
  'all-languages',
  'language',
  'remove-language',
] as const

/**
 * A user group's name, sections, permissions or languages, in its file (story
 * 251); where it starts and who owns it, with the database (story 356).
 */
export default class UsersGroupsUpdate extends UserCommand {
  static override summary =
    'change a user group: its name, sections, permissions, languages, start nodes or owners'
  static override description = [
    "Its name, sections, permissions and languages are in its file, so a group made in the back office is refused them: `crombolo users groups export <alias>` makes it one of the site's first.",
    "Where it starts, whether it changes shared fields and who owns it are kept with this environment's database, for any group; its blueprints, shared fields and owners are its file's when the file names them. With --profile all of it changes on a hosted site, at once.",
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> users groups update editors --section media --permission pages:publish',
    '<%= config.bin %> users groups update translators --no-all-languages --language fr-FR',
    '<%= config.bin %> users groups update translators --no-shared-fields --blueprints-start-at none',
    '<%= config.bin %> users groups update writers --start-at /Home/Blog --media-start-at root --owner editors',
    '<%= config.bin %> users groups update editors --permission pages:publish --profile live',
  ]
  static override args = {
    alias: Args.string({ required: true, description: "the group's alias" }),
  }
  static override flags = {
    name: Flags.string({ summary: 'its name', helpValue: '<name>' }),
    description: Flags.string({ summary: 'its description; "" for none', helpValue: '<text>' }),
    icon: Flags.string({ summary: 'its icon', helpValue: '<icon>' }),
    section: many('a section it may open', '<section>'),
    'remove-section': many('a section it may no longer open', '<section>'),
    permission: many('a permission it holds', '<permission>'),
    'remove-permission': many('a permission it no longer holds', '<permission>'),
    'all-languages': Flags.boolean({ summary: 'it may edit every language', allowNo: true }),
    language: many('a language it may edit', '<iso>'),
    'remove-language': many('a language it may no longer edit', '<iso>'),
    ...placeFlags,
    'new-owner': Flags.string({
      summary: "who takes the open workspaces of the group's people the change takes rights from",
      helpValue: '<user>',
    }),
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
    const { args, flags } = await this.parse(UsersGroupsUpdate)
    const place = placeChangeOf(flags)
    const fileFlagged = FILE_FLAGS.some((name) => flags[name] !== undefined)
    const changes = {
      name: flags.name,
      description: flags.description,
      icon: flags.icon,
      addSections: sectionNames(this, flags.section),
      removeSections: sectionNames(this, flags['remove-section']),
      addPermissions: permissionVerbs(flags.permission),
      removePermissions: permissionVerbs(flags['remove-permission']),
      allLanguages: flags['all-languages'],
      addLanguages: flags.language,
      removeLanguages: flags['remove-language'],
    }
    const changeLines = [
      ...(flags.name ? [`  named "${flags.name}"`] : []),
      ...(flags.section ?? []).filter(stillASection).map((s) => `  may open ${s}`),
      ...(flags['remove-section'] ?? [])
        .filter(stillASection)
        .map((s) => `  may no longer open ${s}`),
      ...(flags.permission ?? []).map((p) => `  holds ${p}`),
      ...(flags['remove-permission'] ?? []).map((p) => `  no longer holds ${p}`),
      ...(flags['all-languages'] === undefined
        ? []
        : [flags['all-languages'] ? '  edits every language' : '  edits the languages named']),
      ...(flags.language ?? []).map((l) => `  edits ${l}`),
      ...(flags['remove-language'] ?? []).map((l) => `  no longer edits ${l}`),
    ]
    if (hostedOrHere(flags)) {
      refuseNoApply(flags)
      const dryRun = flags['dry-run']
      if (!fileFlagged) return this.placed(flags, args.alias, place, [], dryRun, flags['new-owner'])
      return withUsers(flags, async (site) => {
        const edited = await (site.groups as HostedGroups).change(args.alias, changes, place, {
          dryRun,
          newOwner: flags['new-owner'],
        })
        this.noted(site, edited.key ?? '', !dryRun && edited.changed.length > 0)
        const said = [
          `The user group "${edited.name}" (${edited.alias}):`,
          ...changeLines,
          ...placeLines(place),
        ]
        return { ...sayEdited(this, edited, said, dryRun), placed: edited.group }
      })
    }
    const { config, loaded } = await siteDefinitions()
    refuseGroupWhereLocked(config)
    const declared = (loaded.set.userGroups ?? []).find(
      (g) => g.alias.toLowerCase() === args.alias.toLowerCase(),
    )
    const { inFile, database } = placesKept(declared, place)
    refuseUnapplied(database, flags)
    const lines = placeLines(database)
    if (!fileFlagged && !placesAnything(inFile))
      return this.placed(flags, args.alias, database, lines, flags['dry-run'], flags['new-owner'])
    // Checked first, so a place that is not there stops the change before its file is written.
    if (placesAnything(database))
      await withUsers(flags, (site) => site.placeGroup(args.alias, database, true))
    const here = await groupsHere(config, loaded)
    const { was: group, next: edited } = decided(() =>
      groupToChange(here, args.alias, changes, place),
    )
    // Story 682: what its people may do is asked of the database before the file changes.
    if (!flags['dry-run'] && !flags['no-apply']) {
      await rehearseGroupChange(
        config,
        group.alias,
        async (tx, now) => {
          await new UserGroupRepository(tx).save({
            ...now,
            sections: edited.sections.map(sectionAppAlias),
            permissions: [...edited.permissions],
            hasAccessToAllLanguages: edited.languages === 'all',
            languages: edited.languages === 'all' ? [] : [...edited.languages],
            holdStartNodes: true,
          })
        },
        flags['new-owner'],
      )
    }
    const change = [
      `The user group "${group.name}" (${group.alias}):`,
      ...changeLines,
      ...placeLines(inFile),
      ...lines,
    ]
    const outcome = await commitDefinitionEditUnnamed(
      this,
      {
        config,
        alias: group.alias,
        ...groupEdit(config, loaded, group.alias, group, edited),
      },
      change,
      flags,
    )
    this.changedNothing = true
    if (!placesAnything(database) || flags['dry-run']) return { ...outcome, placed: null }
    const placed = await withUsers(flags, (site) =>
      this.place(site, args.alias, database, false, flags['new-owner']),
    )
    return { ...outcome, placed: placed.group }
  }

  /** Changes only what the database keeps, saying so first. */
  private async placed(
    flags: Parameters<typeof withUsers>[0],
    alias: string,
    change: GroupPlaceChange,
    lines: string[],
    dryRun: boolean,
    newOwner?: string,
  ): Promise<EditOutcome & { placed: GroupPlaced['group'] | null }> {
    if (!placesAnything(change))
      throw new CliError('usage', 'Nothing to change.', {
        hint: '`crombolo users groups update --help` lists what it changes.',
      })
    return withUsers(flags, async (site) => {
      const placed = await this.place(site, alias, change, dryRun, newOwner)
      this.say(`The user group "${placed.group.name}" (${placed.group.alias}):`)
      for (const line of lines.length > 0 ? lines : placeLines(change)) this.say(line)
      if (dryRun) this.say('\nNothing was changed (--dry-run).')
      else if (placed.changed.length === 0) this.say('  It is already so: nothing changed.')
      return {
        type: placed.group.alias,
        changed: !dryRun && placed.changed.length > 0,
        applied: !dryRun && placed.changed.length > 0,
        findings: [],
        schema: null,
        servers: [],
        hosted: null,
        placed: placed.group,
      }
    })
  }

  /** Where a group starts and who owns it, audited as the group screen's save is. */
  private async place(
    site: UserSite,
    alias: string,
    change: GroupPlaceChange,
    dryRun: boolean,
    newOwner?: string,
  ): Promise<GroupPlaced> {
    const placed = await site.placeGroup(alias, change, dryRun, newOwner)
    this.noted(site, placed.group.key, !dryRun && placed.changed.length > 0)
    return placed
  }
}
