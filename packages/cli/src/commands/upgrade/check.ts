import { createExtensionRegistry } from '@crombolo/backoffice-host/registry'
import { groupLosingSays } from '@crombolo/data'
import {
  bundlesWithMergeChoices,
  loadSiteConfig,
  mergeChoicesIgnored,
  type RenamedSetting,
  removedSettingWords,
  renamedSettingWords,
  retiredSettingAdvice,
  retiredSettings,
} from '@crombolo/server'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import * as ops from '../../operations/commands.ts'
import { findingsOf, printFindings } from '../../support/describe.ts'
import { backupTaken, many } from '../../support/flags.ts'
import { cwd, type Io, refusePartlyRestored } from '../../support/site.ts'
import { unopenedField } from '../../support/site-flags.ts'
import {
  loadTypes,
  parseSet,
  raiseVersion,
  timeOffRow,
  timesOffField,
  upgradeCheck,
} from '../../support/types.ts'
import {
  type ActionsMovePlan,
  actionsReport,
  applyActionsMove,
  planActionsMove,
} from '../../support/upgrade-actions.ts'
import { bundleFormsLines, planBundleForms } from '../../support/upgrade-bundle-forms.ts'
import {
  applyFormNames,
  formNamesLines,
  formNamesReport,
} from '../../support/upgrade-form-names.ts'
import { siteFiles } from '../../support/upgrade-forms/code.ts'
import { applyForms, type FormsPlan, formsReport } from '../../support/upgrade-forms/plan.ts'
import { middlewareLines, middlewareProblems } from '../../support/upgrade-middleware.ts'
import {
  applyRenamedNames,
  planRenamedNames,
  renamedNamesLines,
  renamedNamesReport,
} from '../../support/upgrade-names.ts'
import { refusedPublishing, refusedPublishingLine } from '../../support/upgrade-publishing.ts'
import {
  applyRoutes,
  planRoutes,
  routesBlock,
  routesLines,
  routesReport,
} from '../../support/upgrade-routes/plan.ts'
import { unstatedSkipLine, unstatedSkips } from '../../support/upgrade-skips.ts'
import { applyTypesGivenFiles, typeWithNoFileLine } from '../../support/upgrade-types.ts'

export default class UpgradeCheck extends BaseCommand {
  static override summary = "what the deployed definitions would do to this database's data"
  static override description = [
    "Exits 21 when a finding needs a person first, or a page's own request is still open: decide it on the release before.",
    '--fix backs up, then applies the additive part and every conversion early, so the cut-over is short.',
    'A site keeping server actions in actions/ is named with each module and what imports it; --fix moves them into components/actions/, unless one is already there.',
    "A form in a `.form.ts` file is listed with the files it becomes, or with why it is left and what to write in its place; --fix writes the files, every one of a form's or none. A workspace that changed a form, a Library form of before 0.109 and a handler still waiting to run are named and stop it: --fix then changes nothing, the database included.",
    'A form called add, all, delete, entry, forms, retry or state is listed with its new name; --fix renames its file, keeps its entries by giving it the old name as its `key`, and follows it in what imports it.',
    "A route in the config's `routes` is listed with the file in components/routes/ it becomes, or with why it is left and what to write; --fix writes the files, the site's own code that only routes use among them, and takes the routes out of the config: every file or none. What components/routes/ holds already that is no route is named too, as it stops the site starting.",
    'A group file or an extension naming an area or permission as it was before 0.105 is named with what each is now; --fix rewrites the group files. An area taken away in 0.114, Types and forms or Approvals, is named too, and --fix takes it out of the group files.',
    'Each user group the upgrade takes something from is named, with what: nothing is given in its place.',
    "A bundle that still declares `forms`, as before 0.109, is named with what is in it and what to declare in its place. One the site's config imports blocks the upgrade, as the site would not start.",
    'CROMBOLO_WORKSPACES=false is named first: a site with it does not start until it is removed, as Main is changed through workspaces.',
    'A setting under its name of before 0.111 is named with what it is called now: a site with one does not start.',
    'What is in components/middleware/ and is no middleware is named with where to move it: every module there is run as one now, and a site with any other does not start.',
    "Back-office code of the site's that publishes or schedules a page by itself is named with what to call in its place: a page goes live with its workspace.",
    "A type that an earlier release left with no file is named. It stays as it is; --fix writes its file, unless the site's other files have changed since.",
    'How many items are in the recycle bin is said, with how many were changed there and the day from which they go by themselves.',
    'Drafts in Main are counted, with how many workspaces the upgrade moves them into, one for each person.',
    'Pages beside another of the same name are listed with where they are, and changed by nothing here: rename one of them, as a change holding both cannot be passed on to another copy of the site.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> upgrade check',
    '<%= config.bin %> upgrade check --fix',
    '<%= config.bin %> upgrade check --set article.subtitle=None',
  ]
  static override flags = {
    fix: Flags.boolean({
      summary: 'back up, then apply the additive part and every conversion early',
    }),
    set: many('a value for a new mandatory property: <type>.<property>=<value>', '<t.p=v>'),
    'backup-taken': backupTaken,
  }
  static override audit = { category: 'system', action: 'UpgradeFix' } as const
  static override access = 'none' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'classification', type: 'string' },
      { name: 'findings', type: 'array', items: { type: 'object' } },
      { name: 'blocking', type: 'boolean' },
      { name: 'applied', type: 'array', items: { type: 'string' } },
      { name: 'backup', type: 'string', nullable: true },
      { name: 'actions', type: 'object', nullable: true },
      {
        name: 'forms',
        type: 'object',
        nullable: true,
        description:
          "the forms in `.form.ts` files: those converted, those left, what stops it, and the class names the site's files still use (story 751)",
        fields: [
          {
            name: 'converts',
            type: 'array',
            items: {
              type: 'object',
              fields: [
                { name: 'form', type: 'string' },
                { name: 'name', type: 'string' },
                { name: 'file', type: 'string' },
                { name: 'becomes', type: 'array', items: { type: 'string' } },
                { name: 'notes', type: 'array', items: { type: 'string' } },
              ],
            },
          },
          {
            name: 'left',
            type: 'array',
            items: {
              type: 'object',
              fields: [
                { name: 'form', type: 'string' },
                { name: 'file', type: 'string' },
                { name: 'reason', type: 'string' },
                { name: 'write', type: 'string' },
              ],
            },
          },
          {
            name: 'stops',
            type: 'array',
            items: {
              type: 'object',
              fields: [
                { name: 'kind', type: 'string', enum: ['workspace', 'run', 'library'] },
                { name: 'name', type: 'string' },
                { name: 'message', type: 'string' },
              ],
            },
          },
          {
            name: 'classes',
            type: 'array',
            items: {
              type: 'object',
              fields: [
                { name: 'file', type: 'string' },
                { name: 'line', type: 'integer' },
                { name: 'was', type: 'string' },
                { name: 'becomes', type: 'string' },
              ],
            },
          },
          { name: 'library', type: 'object' },
          { name: 'notes', type: 'array', items: { type: 'string' } },
          { name: 'converted', type: 'array', items: { type: 'string' } },
        ],
      },
      {
        name: 'formNames',
        type: 'object',
        nullable: true,
        description:
          'the forms with a name Crombolo uses itself: those renamed, those left, and each workspace that stops it (story 780)',
        fields: [
          {
            name: 'renames',
            type: 'array',
            items: {
              type: 'object',
              fields: [
                { name: 'form', type: 'string' },
                { name: 'file', type: 'string' },
                { name: 'becomes', type: 'string' },
              ],
            },
          },
          {
            name: 'left',
            type: 'array',
            items: {
              type: 'object',
              fields: [
                { name: 'form', type: 'string' },
                { name: 'file', type: 'string' },
                { name: 'reason', type: 'string' },
                { name: 'write', type: 'string' },
              ],
            },
          },
          { name: 'stops', type: 'array', items: { type: 'string' } },
          { name: 'imports', type: 'array', items: { type: 'string' } },
          { name: 'renamed', type: 'array', items: { type: 'string' } },
        ],
      },
      {
        name: 'routes',
        type: 'object',
        nullable: true,
        description:
          "the routes the config lists: those that move, those left, the site's own files that go with them, and what in components/routes/ stops the site starting (story 768)",
        fields: [
          {
            name: 'moves',
            type: 'array',
            items: {
              type: 'object',
              fields: [
                { name: 'route', type: 'string' },
                { name: 'file', type: 'string' },
                { name: 'name', type: 'string' },
              ],
            },
          },
          {
            name: 'left',
            type: 'array',
            items: {
              type: 'object',
              fields: [
                { name: 'route', type: 'string' },
                { name: 'reason', type: 'string' },
                { name: 'write', type: 'string' },
              ],
            },
          },
          {
            name: 'files',
            type: 'array',
            items: {
              type: 'object',
              fields: [
                { name: 'from', type: 'string' },
                { name: 'to', type: 'string' },
              ],
            },
          },
          { name: 'rewritten', type: 'array', items: { type: 'string' } },
          { name: 'problems', type: 'array', items: { type: 'string' } },
          { name: 'moved', type: 'array', items: { type: 'string' } },
        ],
      },
      {
        name: 'renamed',
        type: 'object',
        fields: [
          { name: 'groupFiles', type: 'array', items: { type: 'object' } },
          { name: 'extensions', type: 'array', items: { type: 'object' } },
          { name: 'written', type: 'array', items: { type: 'string' } },
        ],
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
        name: 'ciWithoutGroup',
        type: 'array',
        items: {
          type: 'object',
          fields: [
            { name: 'name', type: 'string' },
            { name: 'repository', type: 'string' },
          ],
        },
      },
      {
        name: 'perPageRequests',
        type: 'array',
        description:
          "each page's own request still open, which stops the upgrade until it is decided on the release before (story 692)",
        items: {
          type: 'object',
          fields: [
            { name: 'key', type: 'string' },
            { name: 'page', type: 'string' },
            { name: 'workflow', type: 'string' },
            { name: 'action', type: 'string' },
            { name: 'state', type: 'string' },
            { name: 'stages', type: 'array', items: { type: 'string' } },
          ],
        },
      },
      {
        name: 'workflowChanges',
        type: 'array',
        items: {
          type: 'object',
          fields: [
            { name: 'workspace', type: 'string' },
            { name: 'files', type: 'array', items: { type: 'string' } },
          ],
        },
      },
      {
        name: 'nowLive',
        type: 'array',
        description:
          'each open workspace holding pages only saved, which go live with it from this release (story 793)',
        items: {
          type: 'object',
          fields: [
            { name: 'workspace', type: 'string' },
            { name: 'pages', type: 'array', items: { type: 'string' } },
          ],
        },
      },
      {
        name: 'drafts',
        type: 'object',
        description:
          'the drafts in Main the upgrade moves, into how many workspaces, one for each person (story 1121), and how many scheduled changes it makes of the times pages have (story 1122)',
        fields: [
          { name: 'drafts', type: 'integer' },
          { name: 'workspaces', type: 'integer' },
          { name: 'scheduled', type: 'integer' },
        ],
      },
      timesOffField(
        'the times set on pages in open workspaces, which the upgrade takes off (story 1122)',
      ),
      {
        name: 'webhookChanges',
        type: 'array',
        description:
          'each open workspace changing a webhook file, which the upgrade takes out (story 708)',
        items: {
          type: 'object',
          fields: [
            { name: 'workspace', type: 'string' },
            { name: 'files', type: 'array', items: { type: 'string' } },
          ],
        },
      },
      {
        name: 'webhookFiles',
        type: 'array',
        description: 'each file in schema/webhooks/, no longer read: delete it from the repository',
        items: { type: 'string' },
      },
      {
        name: 'sameNames',
        type: 'array',
        description: 'the pages beside another of the same name, for one to be renamed (story 739)',
        items: {
          type: 'object',
          fields: [
            { name: 'name', type: 'string' },
            { name: 'culture', type: 'string', nullable: true },
            { name: 'place', type: 'string' },
            { name: 'pages', type: 'array', items: { type: 'string' } },
          ],
        },
      },
      unopenedField,
      {
        name: 'filesLeft',
        type: 'array',
        description:
          'the number of each workspace that is gone and left its files, which nothing uses (story 1263)',
        items: { type: 'integer' },
      },
      {
        name: 'recycleBin',
        type: 'object',
        nullable: true,
        description:
          'what the recycle bin holds, which goes by itself from that day; null where nothing does, or once the site has started on this release (story 1152)',
        fields: [
          { name: 'items', type: 'integer' },
          {
            name: 'changed',
            type: 'integer',
            description:
              'those of them changed, or with something changed, since they were deleted (story 1155)',
          },
          { name: 'from', type: 'string' },
        ],
      },
      {
        name: 'refusedPublishing',
        type: 'array',
        description:
          "each of the site's files that publishes or schedules a page by itself, refused now (story 1119)",
        items: {
          type: 'object',
          fields: [
            { name: 'file', type: 'string' },
            { name: 'calls', type: 'array', items: { type: 'string' } },
          ],
        },
      },
      {
        name: 'typesWithNoFile',
        type: 'array',
        description:
          'each type with no file, which stays as it is, and the file --fix writes where nothing else in the files has changed (story 1285)',
        items: {
          type: 'object',
          fields: [
            { name: 'alias', type: 'string' },
            { name: 'name', type: 'string' },
            { name: 'file', type: 'string' },
          ],
        },
      },
      {
        name: 'unstatedSkip',
        type: 'array',
        description: 'each workflow whose file does not say publishersMaySkip, now off (story 671)',
        items: {
          type: 'object',
          fields: [
            { name: 'workflow', type: 'string' },
            { name: 'file', type: 'string' },
          ],
        },
      },
      {
        name: 'retiredSettings',
        type: 'array',
        description:
          'each setting this release no longer reads that the site still sets (story 670)',
        items: { type: 'string' },
      },
      {
        name: 'removedSettings',
        type: 'array',
        description:
          'each setting turning workspaces off, which stops the site until it is removed (story 1114)',
        items: { type: 'string' },
      },
      {
        name: 'renamedSettings',
        type: 'array',
        description:
          'each setting under its old name, which stops the site until it is renamed (story 794)',
        items: {
          type: 'object',
          fields: [
            { name: 'was', type: 'string' },
            { name: 'now', type: 'string' },
          ],
        },
      },
      {
        name: 'refusedSettings',
        type: 'array',
        description:
          'each number setting given something it does not take, which stops the site until it is put right (story 1212)',
        items: { type: 'string' },
      },
      {
        name: 'webhookEvents',
        type: 'array',
        description: "each webhook the upgrade moves to an event's new name (story 794)",
        items: {
          type: 'object',
          fields: [
            { name: 'webhook', type: 'string' },
            { name: 'was', type: 'string' },
            { name: 'now', type: 'string' },
          ],
        },
      },
      {
        name: 'mergeChoices',
        type: 'array',
        description:
          'each extension that still asks questions as a workspace is published, which are no longer asked (story 786)',
        items: { type: 'string' },
      },
      {
        name: 'bundleForms',
        type: 'array',
        items: {
          type: 'object',
          fields: [
            { name: 'bundle', type: 'string' },
            { name: 'blocks', type: 'boolean' },
            { name: 'fields', type: 'array', items: { type: 'string' } },
            { name: 'handlers', type: 'array', items: { type: 'string' } },
            { name: 'message', type: 'string' },
          ],
        },
      },
      {
        name: 'middleware',
        type: 'array',
        description:
          'each thing in components/middleware/ that would stop the site starting (story 770)',
        items: { type: 'string' },
      },
      {
        name: 'deprecated',
        type: 'array',
        items: {
          type: 'object',
          fields: [
            { name: 'group', type: 'string' },
            { name: 'permission', type: 'string' },
            { name: 'goesIn', type: 'string' },
          ],
        },
      },
    ],
    outcomes: ['blocked'],
  } as const

  async run() {
    const { flags } = await this.parse(UpgradeCheck)
    const removedSettings: string[] = []
    const renamedSettings: RenamedSetting[] = []
    const refusedSettings: string[] = []
    const config = await loadSiteConfig(cwd(), {
      stops: ({ removed, renamed, refused }) => {
        removedSettings.push(...removed)
        renamedSettings.push(...renamed)
        refusedSettings.push(...refused)
      },
    })
    await refusePartlyRestored(config)
    for (const setting of removedSettings) this.say(`  setting  ${removedSettingWords(setting)}`)
    for (const setting of renamedSettings)
      this.say(
        `  setting  ${renamedSettingWords(setting)} The site does not start until it is renamed.`,
      )
    for (const says of refusedSettings)
      this.say(`  setting  ${says} The site does not start until it is put right.`)
    const set = parseSet(flags.set)
    const actions = planActionsMove(config)
    const names = () => planRenamedNames(config, loadTypes(config))
    const bundleForms = planBundleForms(config)
    const middleware = await middlewareProblems(config)
    const codeBlocks =
      bundleForms.some(({ blocks }) => blocks) ||
      middleware.length > 0 ||
      removedSettings.length > 0 ||
      renamedSettings.length > 0 ||
      refusedSettings.length > 0
    for (const line of bundleFormsLines(bundleForms)) this.say(line)
    for (const line of middlewareLines(middleware)) this.say(line)
    // What stops a form's conversion is settled on the release before, so the database is left as that has it.
    const found = await ops.formsPlan(config)
    const misnamed = await ops.formNamesPlan(config)
    const stopped = flags.fix && found.stops.length + misnamed.stops.length > 0
    if (!flags.fix || stopped) {
      this.changedNothing = true
      printActions(this, actions)
      const forms = found
      printForms(this, forms, stopped ? false : undefined)
      for (const line of formNamesLines(misnamed, stopped ? false : undefined)) this.say(line)
      const routes = await planRoutes(config)
      for (const line of routesLines(routes, stopped ? false : undefined)) this.say(line)
      const renamed = names()
      for (const line of renamedNamesLines(renamed)) this.say(line)
      const report = await upgradeCheck(this, config, set)
      // Story 687: workflows off, nothing of them is listed.
      const unstatedSkip = report.workflowsOn ? unstatedSkips(config, loadTypes(config)) : []
      for (const held of unstatedSkip) this.say(unstatedSkipLine(held))
      const noFile = await ops.typesWithNoFilePlan(config)
      for (const one of noFile.types)
        this.say(typeWithNoFileLine(one, noFile.edits.length > 0 ? 'fixes' : 'left'))
      const publishing = refusedPublishing(siteFiles(config).code)
      for (const held of publishing) this.say(refusedPublishingLine(held))
      const retired = retiredSettings(config)
      for (const name of retired)
        this.say(`  setting  ${name} is no longer read: ${retiredSettingAdvice(name)}`)
      const mergeChoices = bundlesWithMergeChoices(
        config.bundles,
        createExtensionRegistry(config.siteDir, { cache: false }).bundles().bundles,
      )
      for (const id of mergeChoices) this.say(`  extension  ${mergeChoicesIgnored(id)}`)
      const blocking =
        report.blocking ||
        actions.blocks.length > 0 ||
        forms.left.length > 0 ||
        forms.stops.length > 0 ||
        misnamed.left.length + misnamed.stops.length > 0 ||
        routesBlock(routes) ||
        codeBlocks
      if (blocking) this.outcome = 'blocked'
      return {
        classification: report.classification,
        findings: findingsOf(report.findings),
        blocking,
        applied: [],
        backup: null,
        actions: actionsReport(actions),
        forms: formsReport(forms),
        formNames: formNamesReport(misnamed),
        routes: routesReport(routes),
        renamed: renamedNamesReport(renamed),
        bundleForms,
        middleware,
        removedSettings,
        renamedSettings,
        refusedSettings,
        deprecated: report.deprecated,
        groupsLosing: report.groupsLosing,
        ciWithoutGroup: report.ciWithoutGroup,
        perPageRequests: report.perPageRequests,
        workflowChanges: report.workflowChanges,
        nowLive: report.nowLive,
        drafts: {
          drafts: report.drafts.drafts,
          workspaces: report.drafts.workspaces,
          scheduled: report.drafts.scheduled,
        },
        timesOff: report.drafts.timesOff.map(timeOffRow),
        webhookEvents: report.webhookEvents,
        webhookChanges: report.webhookChanges,
        webhookFiles: report.webhookFiles,
        sameNames: report.sameNames,
        filesLeft: report.filesLeft,
        unopened: report.unopened,
        recycleBin: report.recycleBin,
        refusedPublishing: publishing,
        typesWithNoFile: noFile.types,
        unstatedSkip,
        retiredSettings: retired,
        mergeChoices,
      }
    }
    const fix = await ops.upgradeFix(config, { set, backupTaken: flags['backup-taken'] })
    if (fix.backup.path) this.progress(`  backup   ${fix.backup.path}`)
    this.say(
      `  sync     ${fix.sync.action}${fix.sync.deferred.length > 0 ? ` (deferred to the cut-over: ${fix.sync.deferred.join(', ')})` : ''}`,
    )
    for (const name of fix.applied) this.say(`  applied  ${name}`)
    if (fix.skipped > 0)
      this.say(`  skipped  ${fix.skipped} value(s) a converter refused; see the findings`)
    for (const held of fix.groupsLosing) this.say(`  group    ${groupLosingSays(held)}`)
    printFindings(this, fix)
    const moved = applyActionsMove(config, actions)
    printActions(this, actions, moved)
    // Read again: the actions above may have moved what a form's page imports.
    const forms = await ops.formsPlan(config)
    const converted = applyForms(config, forms)
    printForms(this, forms, converted)
    if (converted) await raiseVersion(this, config)
    // Read again: one converted above may have such a name.
    const formNames = await ops.formNamesPlan(config)
    const named = applyFormNames(config, formNames)
    for (const line of formNamesLines(formNames, named)) this.say(line)
    const routes = await planRoutes(config)
    const routesMoved = applyRoutes(config, routes)
    for (const line of routesLines(routes, routesMoved)) this.say(line)
    // After the sync above, which took the files' hash as an earlier release wrote it.
    const renamed = names()
    const written = applyRenamedNames(config, renamed)
    if (written.length > 0 && renamed.groupFiles.some(({ dropped }) => dropped.length > 0))
      await raiseVersion(this, config, { dropped: true })
    for (const line of renamedNamesLines(renamed, written)) this.say(line)
    const noFile = await ops.typesWithNoFilePlan(config)
    await applyTypesGivenFiles(this, config, noFile)
    const waits =
      actions.blocks.length > 0 ||
      forms.left.length > 0 ||
      forms.stops.length > 0 ||
      formNames.left.length + formNames.stops.length > 0 ||
      routesBlock(routes) ||
      codeBlocks
    const blocking = fix.findings.some((f) => f.kind === 'blocking') || waits
    if (waits) this.outcome = 'blocked'
    return {
      classification: fix.classification,
      findings: findingsOf(fix.findings),
      blocking,
      applied: fix.applied,
      backup: fix.backup.path ?? null,
      actions: actionsReport(actions, moved),
      forms: formsReport(forms, converted),
      formNames: formNamesReport(formNames, named),
      routes: routesReport(routes, routesMoved),
      renamed: renamedNamesReport(renamed, written),
      bundleForms,
      middleware,
      removedSettings,
      renamedSettings,
      refusedSettings,
      deprecated: [],
      groupsLosing: fix.groupsLosing,
      typesWithNoFile: noFile.types,
    }
  }
}

/** Story 646: the site's actions still in `actions/`, and what became of them. */
function printActions(io: Io, plan: ActionsMovePlan, moved?: boolean) {
  const report = actionsReport(plan, moved)
  if (!report) return
  if (moved) {
    for (const to of report.moved) io.say(`  moved    ${to}`)
    for (const importer of report.importers) io.say(`  imports  ${importer.file} rewritten`)
    if (report.config) io.say('  config   actions taken out of crombolo.config.ts')
    if (report.packageImport) io.say('  package  #actions/* taken out of package.json')
    return
  }
  io.say(
    'Server actions are kept in components/actions/ now; this site still keeps them in their old place, and will not start until they move:',
  )
  for (const module of report.modules) io.say(`  action   ${module}`)
  for (const importer of report.importers)
    io.say(`  imports  ${importer.file}: ${importer.modules.join(', ')}`)
  if (report.config) io.say('  config   crombolo.config.ts lists actions')
  if (report.packageImport) io.say('  package  package.json maps #actions/*')
  for (const block of report.blocks) io.say(`  stops    ${block.file} ${block.reason}`)
  io.say(
    report.blocks.length === 0
      ? 'Run `crombolo upgrade check --fix` to move them.'
      : moved === false
        ? 'Nothing was moved: settle each of these, then run `crombolo upgrade check --fix` again.'
        : '`--fix` moves nothing until each of these is settled.',
  )
}

/** Story 751: the site's forms as they were before, what each becomes, and what became of them. */
function printForms(io: Io, plan: FormsPlan, converted?: boolean) {
  const { converts, left, stops, classes, notes } = plan
  if (converts.length + left.length > 0)
    io.say(
      converted
        ? 'Forms are components over a type and an action now:'
        : 'Forms are components over a type and an action now. This site has forms as they were before, and will not start until none is left:',
    )
  for (const form of converts) {
    io.say(`  form     ${form.file}${converted ? ' converted' : ''}: ${form.becomes.join(', ')}`)
    for (const note of form.notes) io.say(`             ${note}`)
  }
  for (const form of left) {
    io.say(`  left     ${form.file}: ${form.reason}`)
    io.say(`             write ${form.write}`)
  }
  for (const stop of stops) io.say(`  stops    ${stop.message}`)
  for (const note of notes) io.say(`  forms    ${note}`)
  for (const one of classes)
    io.say(`  class    ${one.file}:${one.line} names .${one.was}, which is .${one.becomes} now`)
  if (converted || converts.length + left.length + stops.length === 0) return
  if (stops.length > 0)
    io.say(
      converted === false
        ? 'Nothing was changed, the database included: settle each of these, then run `crombolo upgrade check --fix` again.'
        : '`--fix` converts no form until each of these is settled.',
    )
  else if (converts.length > 0 && converted === undefined)
    io.say('Run `crombolo upgrade check --fix` to convert them.')
}
