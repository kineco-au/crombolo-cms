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
import {
  applyWorkspaces,
  openWorkspaces,
  planWorkspaces,
} from '../../support/upgrade-workspaces.ts'

type Pages = Awaited<ReturnType<typeof pagesOnTemplates>>

/** What became of the open workspaces. */
interface WorkspacesDone {
  /** Any workspace was converted or discarded, or would be under `--dry-run`. */
  any: boolean
  converted: string[]
  discarded: string[]
}

export default class UpgradeDefinitions extends BaseCommand {
  static override summary =
    "convert this site's definitions, content and templates to TypeScript, in this release's layout"
  static override description = [
    'Run it before upgrading past 0.92: the release after reads only TypeScript.',
    'Run it before starting 0.94 on a site from before it: it moves every definition into components/, and the imports that name them, in the site and in its open workspaces.',
    'Each open workspace is converted with the site, so it merges afterwards with only its own changes. One that cannot be converted stops the command before anything is written; --discard-workspace discards it instead. Run again on a site whose workspaces were left behind, it converts them.',
    'It reports before it writes, and writes nothing when the converted site would not load as the same schema.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> upgrade definitions --dry-run',
    '<%= config.bin %> upgrade definitions',
  ]
  static override flags = {
    'dry-run': Flags.boolean({ summary: 'say what would change, and write nothing' }),
    'discard-workspace': Flags.string({
      summary: 'discard this open workspace, by its name, rather than convert it',
      multiple: true,
    }),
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
      { name: 'workspaces', type: 'array', items: { type: 'string' } },
      { name: 'discarded', type: 'array', items: { type: 'string' } },
    ],
    errors: ['refused'],
    outcomes: ['problems_found'],
  } as const

  async run() {
    const { flags } = await this.parse(UpgradeDefinitions)
    const config = await siteConfig()
    const dryRun = flags['dry-run'] === true
    const discarding = flags['discard-workspace'] ?? []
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
      return this.moveLayout(config, { dryRun, discarding, pages }, plan.report)
    this.tell(plan.report)
    // Story 529: every open workspace planned before anything is written, then all at once.
    const done = await this.withWorkspaces(config, {
      dryRun,
      discarding,
      pages,
      which: 'all',
      apply: () => applyConversion(plan),
    })
    if (dryRun) {
      this.changedNothing = true
      this.say('Nothing was written (--dry-run).')
      return { written: false, report: plan.report, types: [], ...this.named(done) }
    }
    this.say(`  wrote    ${plan.writes.size} file(s), removed ${plan.removes.length}`)
    const typed = await this.typed(config)
    if (typed.length > 0) this.say('These templates are written as converted; fix them by hand.')
    return { written: true, report: plan.report, types: typed, ...this.named(done) }
  }

  private named(done: WorkspacesDone) {
    return { workspaces: done.converted, discarded: done.discarded }
  }

  private async typed(config: CromboloConfig): Promise<string[]> {
    const typed = await checkTypes(config.siteDir)
    if (typed.note) this.say(`  types    ${typed.note}`)
    for (const problem of typed.problems) this.say(`  [types]  ${problem}`)
    if (typed.problems.length > 0) this.outcome = 'problems_found'
    return typed.problems
  }

  /**
   * Story 529: the open workspaces converted, or those `which` picks, each from its own
   * rows, and the ones named discarded. Every one is planned first: one that cannot be
   * converted and is not named stops the command before anything is written. `apply`
   * writes the site's own files, inside the same transaction as the workspaces.
   */
  private async withWorkspaces(
    config: CromboloConfig,
    options: {
      dryRun: boolean
      discarding: readonly string[]
      pages: Pages
      which: 'all' | 'left behind'
      apply: () => void
    },
  ): Promise<WorkspacesDone> {
    try {
      return await withLayoutDb(
        config,
        async (db) => {
          if (!db) {
            if (options.discarding.length > 0)
              throw new ConversionError(
                'The site has no database yet, so it has no workspaces to discard; nothing was written.',
              )
            if (!options.dryRun) options.apply()
            return { any: false, converted: [], discarded: [] }
          }
          const planned = await planWorkspaces(db, {
            siteDir: config.siteDir,
            pages: options.pages,
            which: options.which,
          })
          const named = new Set(options.discarding)
          const unknown = [...named].filter((name) => !planned.open.some((w) => w.name === name))
          if (unknown.length > 0)
            throw new ConversionError(
              `No open workspace is called ${unknown.map((n) => `"${n}"`).join(' or ')}, so nothing was written.`,
            )
          const discard = planned.open.filter((w) => named.has(w.name))
          const converted = planned.conversions.filter((w) => !named.has(w.name))
          const stuck = planned.refused.filter((w) => !named.has(w.name))
          for (const w of converted)
            this.say(
              `  workspace ${w.name}: converted with the site, ${w.changed} file(s) of its own kept`,
            )
          for (const w of discard) this.say(`  workspace ${w.name}: discarded`)
          for (const w of stuck)
            this.say(`  workspace ${w.name}: cannot be converted: ${w.problem}`)
          if (stuck.length > 0)
            throw new ConversionError(
              `${stuck.length === 1 ? 'An open workspace' : `${stuck.length} open workspaces`} cannot be converted, so nothing was written. Merge or discard ${stuck.length === 1 ? 'it' : 'each'} first, or name ${stuck.length === 1 ? 'it' : 'each'} with --discard-workspace "<name>" to discard ${stuck.length === 1 ? 'it' : 'them'} here.`,
            )
          const done = {
            any: converted.length + discard.length > 0,
            converted: converted.map((w) => w.name),
            discarded: discard.map((w) => w.name),
          }
          if (options.dryRun) return done
          await db.transaction(async (tx) => {
            await applyWorkspaces(tx, { ...planned, conversions: converted }, discard)
            options.apply()
          })
          return done
        },
        { readOnly: options.dryRun },
      )
    } catch (error) {
      if (error instanceof ConversionError) throw new CliError('refused', error.message)
      throw error
    }
  }

  /** Story 521: a site in TypeScript, in the layout before 0.94, moved into this one. */
  private async moveLayout(
    config: CromboloConfig,
    options: { dryRun: boolean; discarding: readonly string[]; pages: Pages },
    report: ConversionReport,
  ) {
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
      // Story 529: the site is converted, but a workspace may have been left behind.
      const done = await this.withWorkspaces(config, {
        ...options,
        which: 'left behind',
        apply: () => {},
      })
      if (!done.any) {
        this.changedNothing = true
        this.say('Nothing to convert: the site is already in TypeScript, in this layout.')
        return { written: false, report, types: [], ...this.named(done) }
      }
      if (options.dryRun) {
        this.changedNothing = true
        this.say('Nothing was written (--dry-run).')
      }
      return { written: !options.dryRun, report, types: [], ...this.named(done) }
    }
    for (const { from, to } of layout.report.moved) this.say(`  move     ${from} -> ${to}`)
    for (const file of layout.report.edited) this.say(`  edit     ${file}`)
    if (options.dryRun) {
      this.changedNothing = true
      this.say('Nothing was written (--dry-run).')
      return { written: false, report, types: [], workspaces: [], discarded: [] }
    }
    let workspaces: string[]
    let discarded: string[] = []
    try {
      // The files move inside the transaction, so a workspace left unmoved moves nothing.
      workspaces = await withLayoutDb(config, async (db) => {
        if (!db) {
          applyLayout(layout)
          return []
        }
        return db.transaction(async (tx) => {
          const named = new Set(options.discarding)
          const open = await openWorkspaces(tx)
          const unknown = [...named].filter((name) => !open.some((w) => w.name === name))
          if (unknown.length > 0)
            throw new ConversionError(
              `No open workspace is called ${unknown.map((n) => `"${n}"`).join(' or ')}, so nothing was moved.`,
            )
          const discard = open.filter((w) => named.has(w.name))
          await applyWorkspaces(tx, { open: [], conversions: [], refused: [] }, discard)
          discarded = discard.map((w) => w.name)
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
    for (const name of discarded) this.say(`  workspace ${name}: discarded`)
    const typed = await this.typed(config)
    return { written: true, report, types: typed, workspaces, discarded }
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
