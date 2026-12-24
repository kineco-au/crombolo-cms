import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { choiceFlag, choicesField } from '../../support/merge-choices.ts'
import type { WorkSite } from '../../support/work-site.ts'
import { workspaceNamed } from '../../support/work-site.ts'
import {
  type ChangedActions,
  type ChangedMiddleware,
  type ChangedRoutes,
  mergeWithoutApproval,
  mergeWorkspaces,
  onSite,
  sayActions,
  sayMiddleware,
  sayRoutes,
  siteFlags,
  whereField,
} from '../../support/workspace-commands.ts'

export default class WorkspaceMerge extends BaseCommand {
  static override summary =
    'merge workspaces into Main, all or none: a dry run says what it would do and runs the checks'
  static override examples = [
    '<%= config.bin %> workspace merge "Spring sale" --dry-run',
    '<%= config.bin %> workspace merge "Spring sale" --yes --accept-lossy property-retired',
    '<%= config.bin %> workspace merge "Spring sale" --yes --accept-lossy route-removed',
    '<%= config.bin %> workspace merge "Spring sale,Footer" --yes',
    '<%= config.bin %> workspace merge "Recall notice" --without-approval --reason "Product recall" --yes',
    '<%= config.bin %> workspace merge "Spring sale" --choice releases.release=wait --yes',
  ]
  static override args = {
    workspaces: Args.string({
      required: true,
      description: 'one or more, by name or key, separated by commas',
    }),
  }
  static override flags = {
    ...siteFlags,
    'dry-run': Flags.boolean({ summary: 'say what it would do, changing nothing' }),
    yes: Flags.boolean({ summary: 'merge, rather than only saying what would' }),
    'accept-lossy': Flags.string({
      summary: 'a change that loses data, removes or renames, by its id or kind; repeatable',
      multiple: true,
      helpValue: '<item>',
    }),
    'without-approval': Flags.boolean({
      summary: 'an administrator merges it without the approval it waits for; needs --reason',
      dependsOn: ['reason'],
    }),
    reason: Flags.string({
      summary: 'why it is merged without approval; recorded, and told to its approvers',
      helpValue: '<text>',
      dependsOn: ['without-approval'],
    }),
    choice: choiceFlag,
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    confirmationBypassArg: '--yes',
    outputFields: [
      whereField,
      { name: 'merged', type: 'boolean' },
      { name: 'blockers', type: 'array', items: { type: 'string' } },
      { name: 'changeId', type: 'string', nullable: true },
      // Story 769: the addresses it adds, takes away or changes, or would.
      { name: 'routes', type: 'array', items: { type: 'object' } },
      // Story 771: the middleware it adds, takes away or changes, or would, and the order they run in.
      { name: 'middleware', type: 'array', items: { type: 'object' } },
      // Story 723: the action modules it merges, or would, with their actions' ids.
      { name: 'actions', type: 'array', items: { type: 'object' } },
      choicesField,
      {
        name: 'warnings',
        type: 'array',
        items: { type: 'string' },
        description: 'the names pages could not have, and what they are called (story 739)',
      },
      {
        name: 'nothingToDo',
        type: 'boolean',
        description: 'there when the merge changes nothing in Main (story 782)',
      },
    ],
    outcomes: ['conflicts_found', 'lossy_unaccepted'],
    errors: ['usage', 'auth', 'not_found', 'refused', 'conflict', 'confirmation_required'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspaceMerge)
    const names = args.workspaces
      .split(',')
      .map((n) => n.trim())
      .filter(Boolean)
    const first = names.length === 1 ? names[0] : undefined
    if (flags['without-approval']) {
      if (!first) this.fail('usage', 'Merge one workspace at a time without approval.')
      return onSite(this, flags, first, async (site, chosen) => {
        const key = (chosen ?? (await workspaceNamed(site, first as string))).key
        const changes = await this.#changes(site, [key])
        const { outcome, changedNothing, ...merged } = await mergeWithoutApproval(this, site, key, {
          ...flags,
          reason: flags.reason as string,
        })
        if (outcome) this.outcome = outcome
        if (changedNothing) this.changedNothing = true
        return { ...merged, ...changes }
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
      if (!chosen && !whole) this.say(`  merging ${names.join(', ')} as one`)
      const changes = await this.#changes(site, keys)
      const { outcome, changedNothing, ...merged } = await mergeWorkspaces(this, site, keys, flags)
      if (outcome) this.outcome = outcome
      if (changedNothing) this.changedNothing = true
      return { ...merged, ...changes }
    })
  }

  /** What the workspaces change of the site's routes, middleware and actions, said first (stories 723, 769, 771). */
  async #changes(site: WorkSite, keys: string[]) {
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
    }
    sayRoutes(this, routes)
    sayMiddleware(this, middleware)
    sayActions(this, actions)
    return { routes, middleware, actions }
  }
}
