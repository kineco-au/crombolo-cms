import { BaseCommand } from '../../base.ts'
import {
  publishChosen,
  publishFields,
  publishFlags,
  publishTime,
} from '../../support/publish-command.ts'
import { orEnvironment } from '../../support/site-flags.ts'
import { workspaceNamed } from '../../support/work-site.ts'
import { onSite } from '../../support/workspace-commands.ts'
import { needsSchedules } from '../../support/workspace-requests.ts'

export default class WorkspacePublish extends BaseCommand {
  static override summary =
    'publish workspaces, all or none: a dry run says what it would do and runs the checks'
  static override description =
    'One that is approved and held is published on its approvals, by anyone who may publish it, on its own. --at schedules it: nothing of it is live before then, all of it goes live then as you, and it takes no change while it waits. Given again, it is the new time. --until unpublishes the pages it puts up again at a later time, by a change of its own made as this is published; pages that were live already stay. With none named, it is the one in CROMBOLO_WORKSPACE.'
  static override examples = [
    '<%= config.bin %> workspace publish "Spring sale" --dry-run',
    '<%= config.bin %> workspace publish "Spring sale" --yes --accept-lossy property-retired',
    '<%= config.bin %> workspace publish "Spring sale" --yes --accept-lossy route-removed',
    '<%= config.bin %> workspace publish "Spring sale,Footer" --yes',
    '<%= config.bin %> workspace publish "Spring sale" --at 2027-03-01T09:00:00Z --yes',
    '<%= config.bin %> workspace publish "Summer offer" --until 2027-08-31T17:00:00Z --yes',
    '<%= config.bin %> workspace publish "New pricing" --at 2027-03-08T09:00:00Z --settle all=mine --yes',
    '<%= config.bin %> workspace publish "Recall notice" --without-approval --reason "Product recall" --yes',
  ]
  static override args = {
    workspaces: orEnvironment('one or more, by name or key, separated by commas'),
  }
  static override flags = publishFlags
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    confirmationBypassArg: '--yes',
    outputFields: publishFields,
    outcomes: ['conflicts_found', 'lossy_unaccepted'],
    errors: [
      'usage',
      'auth',
      'not_found',
      'refused',
      'conflict',
      'confirmation_required',
      'timeout',
      'unavailable',
    ],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspacePublish)
    const written = args.workspaces as string
    const names = written
      .split(',')
      .map((n) => n.trim())
      .filter(Boolean)
    const first = names.length === 1 ? names[0] : undefined
    const at = publishTime(flags.at)
    if (flags['without-approval']) {
      if (!first) this.fail('usage', 'Publish one workspace at a time without approval.')
      return onSite(this, flags, first, async (site, chosen) => {
        const key = (chosen ?? (await workspaceNamed(site, first as string))).key
        return this.#told(await publishChosen(this, site, [key], flags))
      })
    }
    return onSite(this, flags, first, async (site, chosen) => {
      // A name with a comma in it, as a translation job's has, is one workspace.
      const whole = chosen
        ? undefined
        : await workspaceNamed(site, written.trim()).catch(() => undefined)
      const keys = chosen
        ? [chosen.key]
        : whole
          ? [whole.key]
          : await Promise.all(names.map(async (n) => (await workspaceNamed(site, n)).key))
      if (at && at !== 'now') needsSchedules(site)
      if (at && at !== 'now' && keys.length > 1)
        this.fail('usage', 'Schedule one workspace at a time.')
      if (!chosen && !whole) this.say(`  publishing ${names.join(', ')} as one`)
      return this.#told(await publishChosen(this, site, keys, flags, at))
    })
  }

  #told({ outcome, changedNothing, ...published }: Awaited<ReturnType<typeof publishChosen>>) {
    if (outcome) this.outcome = outcome
    if (changedNothing) this.changedNothing = true
    return published
  }
}
