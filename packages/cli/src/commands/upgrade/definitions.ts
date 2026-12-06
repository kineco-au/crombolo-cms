import { type CromboloConfig, checkTypes } from '@crombolo/server'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { siteConfig } from '../../support/site.ts'
import {
  applyConversion,
  ConversionError,
  type ConversionReport,
  pagesOnTemplates,
  planConversion,
} from '../../support/upgrade-definitions.ts'
import {
  applyLayout,
  type LayoutPlan,
  moveWorkspaceFiles,
  planLayout,
  withLayoutDb,
} from '../../support/upgrade-layout.ts'

export default class UpgradeDefinitions extends BaseCommand {
  static override summary =
    "convert this site's definitions, content and templates to TypeScript, in this release's layout"
  static override description = [
    'Run it before upgrading past 0.92: the release after reads only TypeScript.',
    'Run it before starting 0.94 on a site from before it: it moves every definition into components/, and the imports that name them, in the site and in its open workspaces.',
    'It reports before it writes, and writes nothing when the converted site would not load as the same schema.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> upgrade definitions --dry-run',
    '<%= config.bin %> upgrade definitions',
  ]
  static override flags = {
    'dry-run': Flags.boolean({ summary: 'say what would change, and write nothing' }),
  }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'written', type: 'boolean' },
      { name: 'report', type: 'object' },
      { name: 'types', type: 'array', items: { type: 'string' } },
    ],
    errors: ['refused'],
    outcomes: ['problems_found'],
  } as const

  async run() {
    const { flags } = await this.parse(UpgradeDefinitions)
    const config = await siteConfig()
    const pages = await pagesOnTemplates(config)
    let plan: ReturnType<typeof planConversion>
    try {
      plan = planConversion(
        {
          siteDir: config.siteDir,
          schemaDir: config.schemaDir,
          componentsDir: config.componentsDir,
        },
        pages,
      )
    } catch (error) {
      if (error instanceof ConversionError) throw new CliError('refused', error.message)
      throw error
    }
    if (plan.writes.size === 0 && plan.removes.length === 0)
      return this.moveLayout(config, flags['dry-run'] === true, plan.report)
    this.tell(plan.report)
    if (flags['dry-run']) {
      this.changedNothing = true
      this.say('Nothing was written (--dry-run).')
      return { written: false, report: plan.report, types: [] }
    }
    applyConversion(plan)
    this.say(`  wrote    ${plan.writes.size} file(s), removed ${plan.removes.length}`)
    const typed = await checkTypes(config.siteDir)
    if (typed.note) this.say(`  types    ${typed.note}`)
    for (const problem of typed.problems) this.say(`  [types]  ${problem}`)
    if (typed.problems.length > 0) {
      this.say('These templates are written as converted; fix them by hand.')
      this.outcome = 'problems_found'
    }
    return { written: true, report: plan.report, types: typed.problems }
  }

  /** Story 521: a site in TypeScript, in the layout before 0.94, moved into this one. */
  private async moveLayout(config: CromboloConfig, dryRun: boolean, report: ConversionReport) {
    const dirs = {
      siteDir: config.siteDir,
      schemaDir: config.schemaDir,
      componentsDir: config.componentsDir,
    }
    let layout: LayoutPlan
    try {
      layout = planLayout(dirs)
    } catch (error) {
      if (error instanceof ConversionError) throw new CliError('refused', error.message)
      throw error
    }
    if (layout.moves.size === 0) {
      this.changedNothing = true
      this.say('Nothing to convert: the site is already in TypeScript, in this layout.')
      return { written: false, report, types: [] }
    }
    for (const { from, to } of layout.report.moved) this.say(`  move     ${from} -> ${to}`)
    for (const file of layout.report.edited) this.say(`  edit     ${file}`)
    if (dryRun) {
      this.changedNothing = true
      this.say('Nothing was written (--dry-run).')
      return { written: false, report, types: [] }
    }
    let workspaces: string[]
    try {
      // The files move inside the transaction, so a workspace left unmoved moves nothing.
      workspaces = await withLayoutDb(config, async (db) => {
        if (!db) {
          applyLayout(layout)
          return []
        }
        return db.transaction(async (tx) => {
          const moved = await moveWorkspaceFiles(tx, dirs, layout.moves)
          applyLayout(layout)
          return moved
        })
      })
    } catch (error) {
      if (error instanceof ConversionError) throw new CliError('refused', error.message)
      throw error
    }
    this.say(`  moved    ${layout.moves.size} file(s), edited ${layout.report.edited.length}`)
    for (const name of workspaces) this.say(`  workspace ${name}: its files moved with the site`)
    const typed = await checkTypes(config.siteDir)
    if (typed.note) this.say(`  types    ${typed.note}`)
    for (const problem of typed.problems) this.say(`  [types]  ${problem}`)
    if (typed.problems.length > 0) this.outcome = 'problems_found'
    return { written: true, report, types: typed.problems }
  }

  private tell(report: ConversionReport) {
    for (const t of report.severalTemplates)
      this.say(
        `  ${t.type}: kept ${t.kept}; ${t.others.join(', ')} moved to components/shared/, unchanged`,
      )
    if (report.pages.length > 0) {
      this.say('  These pages used another template, and will look like the rest of their type:')
      for (const page of report.pages) this.say(`    ${page.name} (${page.type}): ${page.template}`)
    } else if (!report.pagesRead)
      this.say('  The database could not be read, so pages on another template are not listed.')
    for (const s of report.sharedTemplates)
      this.say(
        `  ${s.file} drew ${s.types.join(', ')}: each has a template of its own that uses it`,
      )
    for (const file of report.untyped)
      this.say(`  ${file}: not typed from its type, as it names no props`)
    for (const file of report.commentsLeft)
      this.say(`  ${file}: some comments had no place, and were left out`)
    for (const file of report.kept) this.say(`  ${file}: already there, left as it is`)
    for (const file of report.writes) this.say(`  write    ${file}`)
    for (const file of report.removes) this.say(`  remove   ${file}`)
  }
}
