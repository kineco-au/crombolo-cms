import { groupLosingSays } from '@crombolo/data'
import { TYPE_IN_USE } from '@crombolo/schema'
import { describeOlderServer } from '@crombolo/server'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import * as ops from '../../operations/commands.ts'
import { findingsOf, upgradedSchema } from '../../support/describe.ts'
import { backupTaken, many } from '../../support/flags.ts'
import { siteConfig } from '../../support/site.ts'
import { withExisting } from '../../support/site-definitions.ts'
import {
  draftsMoveSays,
  parseSet,
  sayToRestart,
  serversField,
  timeOffRow,
  timeOffSays,
  timesMoveSays,
  timesOffField,
} from '../../support/types.ts'

/** What gets a refused upgrade on: a type that items still use only goes where it is said (story 1062). */
const howOn = (reasons: ReadonlyArray<{ code?: string }>) =>
  reasons.some(({ code }) => code === TYPE_IN_USE)
    ? 'Put back the files of the types that were removed, or retire them: `crombolo upgrade --force "<reason>" --force-retire-types`. `crombolo upgrade check` lists everything found.'
    : 'Run `crombolo upgrade check --fix`, resolve what needs a person, and try again.'

export default class Upgrade extends BaseCommand {
  static override summary = 'back up, apply pending framework migrations, cut over, and record them'
  static override description = [
    'Re-checks first, and refuses while a finding is outstanding; `upgrade check --fix` resolves what it can early.',
    '--plan prints the DDL each pending migration would run, and changes nothing.',
    'Last, drafts in Main are moved into a workspace of whoever saved them. Each time a page or a Library item has of its own becomes a scheduled change, and a time set on a page in a workspace is taken off and its owner told. Nothing goes live. A draft that cannot be moved is named, and stays in Main until a later try.',
    'Servers still running an older release are named. Before a step they cannot follow, each is told and answers the holding page (`seo set holdingPage`) until it is replaced; the upgrade waits only until each has said so or stopped.',
  ].join('\n\n')
  static override flags = {
    plan: Flags.boolean({
      summary: 'print the DDL pending framework migrations would run, and stop',
    }),
    force: Flags.string({
      summary: 'go on over outstanding findings, saying why',
      helpValue: '<reason>',
    }),
    'force-retire-types': Flags.boolean({
      summary: 'with --force, retire a type the files no longer have even though content uses it',
      dependsOn: ['force'],
    }),
    set: many('a value for a new mandatory property: <type>.<property>=<value>', '<t.p=v>'),
    'backup-taken': backupTaken,
  }
  static override audit = { category: 'system', action: 'Upgrade' } as const
  static override access = 'none' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'action', type: 'string' },
      { name: 'changed', type: 'boolean' },
      { name: 'backup', type: 'string', nullable: true },
      { name: 'frameworkApplied', type: 'array', items: { type: 'string' } },
      { name: 'bundlesApplied', type: 'array', items: { type: 'object' } },
      {
        name: 'blockMinimums',
        type: 'array',
        items: { type: 'string' },
        description: 'block properties whose minimum no longer stops them being published empty',
      },
      {
        name: 'groupsLosing',
        type: 'array',
        description: 'each user group the upgrade takes something from, and what (story 854)',
        items: {
          type: 'object',
          fields: [
            { name: 'group', type: 'string' },
            { name: 'loses', type: 'array', items: { type: 'string' } },
          ],
        },
      },
      {
        name: 'forcedOver',
        type: 'array',
        items: { type: 'string' },
        description: 'each finding --force went over',
      },
      {
        name: 'drafts',
        type: 'object',
        nullable: true,
        description:
          'the drafts moved out of Main, the workspaces they went into, the scheduled changes made of the times pages had (story 1122), and those left, with why (story 1121)',
        fields: [
          { name: 'moved', type: 'integer' },
          { name: 'workspaces', type: 'array', items: { type: 'string' } },
          { name: 'scheduled', type: 'array', items: { type: 'string' } },
          {
            name: 'left',
            type: 'array',
            items: {
              type: 'object',
              fields: [
                { name: 'key', type: 'string' },
                { name: 'name', type: 'string' },
                { name: 'reason', type: 'string' },
              ],
            },
          },
        ],
      },
      timesOffField(
        'the times no change was made for: those set on pages in open workspaces, and of what could not go live (story 1122)',
      ),
      { name: 'schema', type: 'object', nullable: true },
      { name: 'plan', type: 'object', nullable: true },
      {
        name: 'olderServers',
        type: 'array',
        description: 'servers on an older release, and whether each stepped aside',
        items: {
          type: 'object',
          fields: [
            { name: 'nodeId', type: 'string' },
            { name: 'role', type: 'string', nullable: true },
            { name: 'release', type: 'string', nullable: true },
            { name: 'state', type: 'string' },
            { name: 'pages', type: 'number', nullable: true },
            { name: 'bytes', type: 'number', nullable: true },
            { name: 'fallback', type: 'string', nullable: true },
          ],
        },
      },
      serversField,
    ],
    errors: ['refused'],
  } as const

  async run() {
    const { flags } = await this.parse(Upgrade)
    const config = await siteConfig()
    if (flags.plan) {
      this.changedNothing = true
      const plan = await ops.upgradePlan(config)
      if (plan.steps.length === 0) this.say('No framework migration is pending.')
      const printStep = (step: ops.PlannedStepResult, indent = '') => {
        this.say(
          `\n${indent}== ${step.name} (${step.kind}${step.release ? `, release ${step.release}` : ''})`,
        )
        if (step.unplannable) this.say(`${indent}  unplannable: ${step.unplannable}`)
        for (const sql of step.statements) this.say(`${indent}  ${sql};`)
      }
      for (const step of plan.steps) printStep(step)
      // After core's, in the order `bundles` lists them, because that is the order they run.
      for (const bundle of plan.bundles) {
        this.say(
          `\nbundle ${bundle.id} (${bundle.name}): ${bundle.steps.length === 0 ? 'nothing pending' : `${bundle.steps.length} step(s)`}`,
        )
        for (const step of bundle.steps) printStep(step, '  ')
      }
      this.say(
        plan.site.checked
          ? `\nsite schema: ${plan.site.action} (${plan.site.classification})`
          : '\nsite schema: checked once the framework migrations have run',
      )
      if (plan.drafts.drafts > 0) this.say(`\ndrafts: ${draftsMoveSays(plan.drafts)}`)
      if (plan.drafts.scheduled > 0) this.say(`\ntimes: ${timesMoveSays(plan.drafts.scheduled)}`)
      for (const time of plan.drafts.timesOff) this.say(`  taken off: ${timeOffSays(time)}`)
      return {
        action: 'plan',
        changed: false,
        backup: null,
        frameworkApplied: [],
        bundlesApplied: [],
        blockMinimums: [],
        groupsLosing: [],
        forcedOver: [],
        drafts: null,
        timesOff: [],
        schema: null,
        plan,
        olderServers: [],
        servers: [],
      }
    }
    const result = await ops.upgradeRun(config, {
      force: flags.force,
      forceRetireTypes: flags['force-retire-types'],
      set: parseSet(flags.set),
      backupTaken: flags['backup-taken'],
    })
    if (result.backup.path) this.progress(`  backup   ${result.backup.path}`)
    for (const server of result.older) this.say(`  server   ${describeOlderServer(server)}`)
    const sayApplied = (ran: {
      frameworkApplied: readonly string[]
      bundlesApplied: ReadonlyArray<{ id: string; applied: readonly string[] }>
    }) => {
      for (const name of ran.frameworkApplied) this.say(`  applied  ${name}`)
      for (const bundle of ran.bundlesApplied)
        for (const name of bundle.applied) this.say(`  applied  [${bundle.id}] ${name}`)
    }
    const olderServers = result.older.map((server) => ({
      nodeId: server.nodeId,
      role: server.role,
      release: server.release,
      state: server.state,
      pages: server.held?.pages ?? null,
      bytes: server.held?.bytes ?? null,
      fallback: server.held?.fallback ?? null,
    }))
    if (result.action === 'refused') {
      sayApplied(result)
      this.fail(
        'refused',
        `upgrade refused: ${result.reasons.length} outstanding finding(s).`,
        howOn(result.reasons),
        findingsOf(result.reasons),
      )
    }
    const { moved, workspaces, scheduled, left } = result.drafts
    const drafts = { moved, workspaces, scheduled, left }
    const timesOff = result.drafts.timesOff.map(timeOffRow)
    const sayDrafts = () => {
      if (moved > 0)
        this.say(
          `  drafts   ${moved === 1 ? '1 draft' : `${moved} drafts`} in Main moved into ${workspaces.length === 1 ? '1 workspace' : `${workspaces.length} workspaces`}`,
        )
      if (scheduled.length > 0)
        this.say(
          `  times    ${scheduled.length === 1 ? '1 scheduled change' : `${scheduled.length} scheduled changes`} made of the times pages had`,
        )
      for (const time of result.drafts.timesOff)
        this.warning(`  times    taken off: ${timeOffSays(time)}`)
      for (const { name, reason } of left)
        this.warning(
          `  drafts   the draft of "${name}" is still in Main, and is tried again: ${reason}`,
        )
    }
    if (result.action === 'nothing') {
      this.say('Nothing to upgrade: the database is at this version.')
      sayDrafts()
      return {
        action: result.action,
        changed: moved + scheduled.length + timesOff.length > 0,
        backup: result.backup.path ?? null,
        frameworkApplied: [],
        bundlesApplied: [],
        blockMinimums: [],
        groupsLosing: [],
        forcedOver: [],
        drafts,
        timesOff,
        schema: null,
        plan: null,
        olderServers,
        servers: [],
      }
    }
    sayApplied(result)
    for (const message of result.blockMinimums) this.say(`  check    ${message}`)
    for (const held of result.groupsLosing) this.say(`  group    ${groupLosingSays(held)}`)
    for (const message of result.forcedOver) this.say(`  forced   ${message}`)
    sayDrafts()
    this.say(`  schema   ${upgradedSchema(result.schema)}`)
    const named = result.older.map(({ nodeId }) => nodeId)
    const servers =
      result.schema?.action === 'applied'
        ? await withExisting(config, (db) => sayToRestart(this, db, named))
        : []
    return {
      action: result.action,
      changed: true,
      backup: result.backup.path ?? null,
      frameworkApplied: result.frameworkApplied,
      bundlesApplied: result.bundlesApplied,
      blockMinimums: result.blockMinimums,
      groupsLosing: result.groupsLosing,
      forcedOver: result.forcedOver,
      drafts,
      timesOff,
      schema: result.schema ?? null,
      plan: null,
      olderServers,
      servers: servers ?? [],
    }
  }
}
