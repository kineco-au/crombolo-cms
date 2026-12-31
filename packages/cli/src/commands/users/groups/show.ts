import { type GroupShown, groupPlaceOf, groupShown } from '@crombolo/server'
import { Args } from '@oclif/core'
import { BaseCommand } from '../../../base.ts'
import { permissionName } from '../../../support/names.ts'
import { profileFlags } from '../../../support/remote.ts'
import {
  decided,
  groupsHere,
  siteDefinitions,
  withExisting,
} from '../../../support/site-definitions.ts'
import { describeStart, onHostedGroups } from '../../../support/users.ts'

/** One user group: its sections, permissions and languages, who is in it (story 251), and where it starts (story 356). */
export default class UsersGroupsShow extends BaseCommand {
  static override summary =
    'one user group: its sections, permissions and languages, where it starts and who owns it'
  static override examples = [
    '<%= config.bin %> users groups show editors',
    '<%= config.bin %> users groups show editors --profile live',
  ]
  static override args = {
    alias: Args.string({ required: true, description: "the group's alias" }),
  }
  static override flags = { ...profileFlags }
  static override access = 'site' as const
  static override section = 'users' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    stdoutSchema: {},
    errors: ['not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(UsersGroupsShow)
    const group =
      (await onHostedGroups(flags, (groups) => groups.show(args.alias))) ??
      (await this.groupHere(args.alias))
    const own = group.source === 'site'
    this.say(
      `User group "${group.name}" (${group.alias}), ${own ? "the site's own" : 'made in the back office'}`,
    )
    if (group.description) this.say(`  ${group.description}`)
    this.say(`  sections     ${group.sections.join(', ') || 'none'}`)
    this.say(`  permissions  ${group.permissions.map(permissionName).join(', ') || 'none'}`)
    this.say(
      `  languages    ${group.languages === 'all' ? 'all' : group.languages.join(', ') || 'none'}`,
    )
    if (group.users !== null) this.say(`  users        ${group.users}`)
    if (group.startsAt) {
      this.say(`  content      ${describeStart(group.startsAt.content)}`)
      this.say(`  media        ${describeStart(group.startsAt.media)}`)
      this.say(`  Library      ${describeStart(group.startsAt.library)}`)
      this.say(`  blueprints   ${group.blueprints ?? describeStart(group.startsAt.blueprints)}`)
      this.say("               where it starts is kept with this environment's database")
    }
    if (group.sharedFields !== null)
      this.say(
        `  shared       ${group.sharedFields ? 'changes' : 'leaves'} the fields every language shares`,
      )
    this.say(`  owners       ${group.owners.join(', ') || 'none'}`)
    this.say(
      `               ${group.ownersKeptIn === 'file' ? "kept in the group's file" : "kept with this environment's database"}`,
    )
    if (!own)
      this.say(
        "\n`crombolo users groups export` makes it one of the site's, so the CLI can change it.",
      )
    return { ...group }
  }

  private async groupHere(alias: string): Promise<GroupShown> {
    const { config, loaded } = await siteDefinitions()
    const here = await groupsHere(config, loaded)
    const record = here.database.find(
      (d) => d.group.alias.toLowerCase() === alias.toLowerCase(),
    )?.group
    const place = record ? await withExisting(config, (db) => groupPlaceOf(db, record)) : undefined
    return decided(() => groupShown(here, alias, place))
  }
}
