import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { acceptFlag } from '../../support/accept.ts'
import { type LosingPages, losingLines, withPages } from '../../support/losses.ts'
import type { WorkSite } from '../../support/work-site.ts'
import { workspaceNamed } from '../../support/work-site.ts'
import {
  type AcceptPlan,
  type ChangedActions,
  type ChangedMiddleware,
  type ChangedRoutes,
  goesFields,
  onSite,
  publishWithoutApproval,
  publishWorkspaces,
  sayActions,
  sayMiddleware,
  sayRoutes,
  scheduledFields,
  siteFlags,
  type ToAccept,
  toAcceptField,
  toAcceptOf,
  whereField,
} from '../../support/workspace-commands.ts'
import { needsSchedules, timeAsked } from '../../support/workspace-requests.ts'

export default class WorkspacePublish extends BaseCommand {
  static override summary =
    'publish workspaces, all or none: a dry run says what it would do and runs the checks'
  static override description =
    'One that is approved and held is published on its approvals, by anyone who may publish it, on its own. --at schedules it: nothing of it is live before then, all of it goes live then as you, and it takes no change while it waits. Given again, it is the new time.'
  static override examples = [
    '<%= config.bin %> workspace publish "Spring sale" --dry-run',
    '<%= config.bin %> workspace publish "Spring sale" --yes --accept-lossy property-retired',
    '<%= config.bin %> workspace publish "Spring sale" --yes --accept-lossy route-removed',
    '<%= config.bin %> workspace publish "Spring sale,Footer" --yes',
    '<%= config.bin %> workspace publish "Spring sale" --at 2027-03-01T09:00:00Z --yes',
    '<%= config.bin %> workspace publish "New pricing" --at 2027-03-08T09:00:00Z --settle all=mine --yes',
    '<%= config.bin %> workspace publish "Recall notice" --without-approval --reason "Product recall" --yes',
  ]
  static override args = {
    workspaces: Args.string({
      required: true,
      description: 'one or more, by name or key, separated by commas',
    }),
  }
  static override flags = {
    accept: acceptFlag,
    ...siteFlags,
    'dry-run': Flags.boolean({ summary: 'say what it would do, changing nothing' }),
    yes: Flags.boolean({ summary: 'publish, rather than only saying what would' }),
    at: Flags.string({
      summary: 'schedule it for this time instead, as an ISO date and time',
      helpValue: '<time>',
      exclusive: ['without-approval'],
    }),
    'accept-lossy': Flags.string({
      summary: 'a change that loses data, removes or renames, by its id or kind; repeatable',
      multiple: true,
      helpValue: '<item>',
    }),
    settle: Flags.string({
      summary:
        'with --at: settle a conflict with one scheduled before it, by its id, or all=mine|theirs; repeatable',
      multiple: true,
      helpValue: '<conflict>=mine|theirs',
      dependsOn: ['at'],
    }),
    'without-approval': Flags.boolean({
      summary: 'an administrator publishes it without the approval it waits for; needs --reason',
      dependsOn: ['reason'],
    }),
    reason: Flags.string({
      summary: 'why it is published without approval; recorded, and told to its approvers',
      helpValue: '<text>',
      dependsOn: ['without-approval'],
    }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    confirmationBypassArg: '--yes',
    outputFields: [
      whereField,
      { name: 'published', type: 'boolean' },
      { name: 'blockers', type: 'array', items: { type: 'string' } },
      { name: 'changeId', type: 'string', nullable: true },
      {
        name: 'goesLiveAt',
        type: 'string',
        nullable: true,
        description: 'with --at: when it goes live, or would (story 788)',
      },
      ...goesFields,
      ...scheduledFields,
      {
        ...toAcceptField,
        description:
          'in a dry run, each thing to accept as it is published (story 832), by its id or kind',
      },
      // Story 769: the addresses it adds, takes away or changes, or would.
      { name: 'routes', type: 'array', items: { type: 'object' } },
      // Story 771: the middleware it adds, takes away or changes, or would, and the order they run in.
      { name: 'middleware', type: 'array', items: { type: 'object' } },
      // Story 723: the action modules it publishes, or would, with their actions' ids.
      { name: 'actions', type: 'array', items: { type: 'object' } },
      {
        name: 'warnings',
        type: 'array',
        items: { type: 'string' },
        description: 'the names pages could not have, and what they are called (story 739)',
      },
      {
        name: 'nothingToDo',
        type: 'boolean',
        description: 'there when it changes nothing in Main (story 782)',
      },
    ],
    outcomes: ['conflicts_found', 'lossy_unaccepted'],
    errors: ['usage', 'auth', 'not_found', 'refused', 'conflict', 'confirmation_required'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspacePublish)
    const names = args.workspaces
      .split(',')
      .map((n) => n.trim())
      .filter(Boolean)
    const first = names.length === 1 ? names[0] : undefined
    const at = flags.at === undefined ? undefined : timeAsked(flags.at)
    if (flags['without-approval']) {
      if (!first) this.fail('usage', 'Publish one workspace at a time without approval.')
      return onSite(this, flags, first, async (site, chosen) => {
        const key = (chosen ?? (await workspaceNamed(site, first as string))).key
        const changes = await this.#changes(site, [key], flags)
        const { outcome, changedNothing, ...published } = await publishWithoutApproval(
          this,
          site,
          key,
          {
            ...flags,
            reason: flags.reason as string,
          },
        )
        if (outcome) this.outcome = outcome
        if (changedNothing) this.changedNothing = true
        return { ...published, ...changes }
      })
    }
    return onSite(this, flags, first, async (site, chosen) => {
      // A name with a comma in it, as a translation job's has, is one workspace.
      const whole = chosen
        ? undefined
        : await workspaceNamed(site, args.workspaces.trim()).catch(() => undefined)
      const keys = chosen
        ? [chosen.key]
        : whole
          ? [whole.key]
          : await Promise.all(names.map(async (n) => (await workspaceNamed(site, n)).key))
      if (at) needsSchedules(site)
      if (at && keys.length > 1) this.fail('usage', 'Schedule one workspace at a time.')
      if (!chosen && !whole) this.say(`  publishing ${names.join(', ')} as one`)
      const changes = await this.#changes(site, keys, flags)
      const { outcome, changedNothing, ...published } = await publishWorkspaces(
        this,
        site,
        keys,
        flags,
        at,
      )
      if (outcome) this.outcome = outcome
      if (changedNothing) this.changedNothing = true
      return { ...published, ...changes }
    })
  }

  /** What the workspaces change of the site's routes, middleware and actions, said first (stories 723, 769, 771). */
  async #changes(
    site: WorkSite,
    keys: string[],
    flags: { 'dry-run'?: boolean; yes?: boolean; 'accept-lossy'?: string[] },
  ) {
    const toAccept: Array<ToAccept & { losing?: LosingPages }> = []
    const routes: ChangedRoutes = []
    const middleware: ChangedMiddleware = []
    const actions: ChangedActions = []
    for (const key of keys) {
      const diff = await site
        .json<{
          routes?: ChangedRoutes
          middleware?: ChangedMiddleware
          actions?: ChangedActions
        }>('GET', `workspaces/${key}/diff`)
        .catch(() => undefined)
      routes.push(...(diff?.routes ?? []))
      middleware.push(...(diff?.middleware ?? []))
      actions.push(...(diff?.actions ?? []))
      if (flags['dry-run'] || !flags.yes) {
        const plan = await site
          .json<AcceptPlan>('GET', `workspaces/${key}/publish`)
          .catch(() => undefined)
        toAccept.push(...(await withPages(site, `workspaces/${key}`, toAcceptOf(plan ?? {}))))
      }
    }
    sayRoutes(this, routes)
    sayMiddleware(this, middleware)
    sayActions(this, actions)
    // One not accepted is said by the refusal.
    const accepted = flags['accept-lossy'] ?? []
    for (const { id, kind, says, title, losing } of toAccept)
      if (accepted.includes(id) || accepted.includes(kind)) {
        this.say(`  accept  ${says}`)
        for (const line of losingLines(losing, '    ')) this.say(line)
      } else if (losing) {
        this.say(`  ${title ?? says}`)
        for (const line of losingLines(losing, '    ')) this.say(line)
      }
    return { toAccept, routes, middleware, actions }
  }
}
