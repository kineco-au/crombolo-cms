import { SHOP_TEMPLATE_ALIASES } from '@crombolo/core'
import {
  checkComponents,
  duplicateTemplates,
  fileClashes,
  publicClashes,
  routesBesideOffline,
  templatesIn,
} from '@crombolo/server'
import { BaseCommand } from '../../base.ts'
import {
  alteredLine,
  declaredTypes,
  gapLine,
  publicClashLine,
  typeTemplates,
} from '../../support/components.ts'
import { here } from '../../support/describe.ts'
import { siteConfig } from '../../support/site.ts'

/**
 * A view is loaded when a request renders it, so one that does not compile is a
 * 500 waiting for a visitor. This is that failure brought forward.
 */
export default class ComponentsCheck extends BaseCommand {
  static override summary = 'compile every component, and report a template that draws no page type'
  static override description = 'Exits 20 when a component does not compile or type-check.'
  static override examples = [
    '<%= config.bin %> components check',
    '<%= config.bin %> components check -o json',
  ]
  static override access = 'none' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    outputFields: [
      { name: 'checked', type: 'integer' },
      { name: 'templates', type: 'integer' },
      { name: 'problems', type: 'array', items: { type: 'object' } },
      { name: 'typeProblems', type: 'array', items: { type: 'string' } },
      { name: 'typesNote', type: 'string', nullable: true },
      {
        name: 'strayTemplates',
        type: 'array',
        items: { type: 'string' },
        description: 'components under content-types/ whose name is no page or block type',
      },
      {
        name: 'gaps',
        type: 'array',
        items: { type: 'object' },
        description: 'the gaps marked in templates, which are never a problem',
      },
      {
        name: 'altered',
        type: 'array',
        items: { type: 'object' },
        description:
          'the fields a template alters as it writes them, which a click in the preview cannot find; never a problem',
      },
      {
        name: 'actionWarnings',
        type: 'array',
        items: { type: 'string' },
        description:
          'what a server action, route or middleware module starts as it loads, which is never a problem',
      },
      {
        name: 'middlewareNotRun',
        type: 'array',
        items: { type: 'string' },
        description:
          'why middleware in components/middleware/ is not run (story 770), which is never a problem',
      },
      {
        name: 'interceptOnLive',
        type: 'object',
        description:
          "whether the config's rule for where to intercept would intercept on the live site, and each action whose rule would; a warning, never a problem",
      },
      {
        name: 'publicClashes',
        type: 'array',
        items: { type: 'object' },
        description:
          "public files at an address something else answers; a page is the server's to report, as it starts",
      },
      {
        name: 'fileClashes',
        type: 'array',
        items: { type: 'object' },
        description:
          "published Files something above them always answers in place of, read from the site's database when there is one",
      },
    ],
    outcomes: ['problems_found'],
  } as const

  async run() {
    await this.parse(this.ctor)
    const config = await siteConfig()
    // Story 767: the site's own routes are checked beside what its extensions answer.
    const beside = await routesBesideOffline(config)
    const report = await checkComponents({
      componentsDir: config.componentsDir,
      schemaDir: config.schemaDir,
      siteDir: config.siteDir,
      declaredComponents: [...typeTemplates(config).keys()],
      siteRule: config.interceptIn,
      routesBeside: beside.routes,
      backOfficePath: config.backOfficePath,
      middleware: config.middleware,
      componentMiddleware: config.componentMiddleware,
    })
    const templates = report.declared.length
    this.say(
      `  checked  ${report.components.length} file(s): ${templates} template(s), ` +
        `${report.components.length - templates} component(s)`,
    )
    for (const problem of report.problems)
      this.say(`  [error]  ${problem.file}: ${problem.message}`)
    if (report.types.note) this.say(`  types    ${report.types.note}`)
    else {
      this.say(`  types    tsc --noEmit over ${here(config.siteDir)}`)
      for (const problem of report.types.problems) this.say(`  [types]  ${problem}`)
    }
    // A type's template is the file of its name under content-types/ (stories 498,
    // 520): one of another name draws nothing, which is worth saying but breaks nothing,
    // and two of one name leave only the first drawing.
    const types = new Set(declaredTypes(config).map((type) => type.alias))
    const strayTemplates = [...templatesIn(config.componentsDir, 'type')]
      .filter(([type]) => !types.has(type) && !SHOP_TEMPLATE_ALIASES.includes(type))
      .map(([, alias]) => alias)
    for (const alias of strayTemplates)
      this.say(
        `  [warn]   components/${alias}.tsx draws "${alias.split('/').at(-1)}", which is no page or block type`,
      )
    for (const { type, aliases } of duplicateTemplates(config.componentsDir, 'type'))
      this.say(
        `  [warn]   "${type}" has ${aliases.length} templates, and components/${aliases[0]}.tsx draws it: ` +
          aliases
            .slice(1)
            .map((alias) => `components/${alias}.tsx`)
            .join(', '),
      )
    if (report.routes.length > 0)
      for (const { name, why } of beside.unknown)
        this.say(`  [warn]   ${name}'s routes are not checked against the site's: ${why}`)
    for (const warning of report.actionWarnings) this.say(`  [warn]   ${warning}`)
    for (const why of report.middlewareNotRun) this.say(`  [warn]   ${why}`)
    for (const warning of report.interceptOnLive.warnings) this.say(`  [warn]   ${warning}`)
    for (const gap of report.gaps) this.say(gapLine(gap))
    for (const one of report.altered) this.say(alteredLine(one))
    const clashes = publicClashes({
      publicDir: config.publicDir,
      backOfficePath: config.backOfficePath,
      routes: [...report.routes, ...beside.routes].map(({ route }) => route),
    })
    for (const clash of clashes) this.say(publicClashLine(clash))
    const files = (await fileClashes(config)) ?? []
    for (const file of files)
      this.say(`  [warn]   the File ${file.name} is never served at ${file.path}: ${file.winner}`)
    if (report.problems.length > 0 || report.types.problems.length > 0)
      this.outcome = 'problems_found'
    return {
      checked: report.components.length,
      templates,
      problems: report.problems.map((p) => ({ file: p.file, message: p.message })),
      typeProblems: report.types.problems,
      typesNote: report.types.note ?? null,
      strayTemplates,
      gaps: report.gaps,
      altered: report.altered,
      actionWarnings: report.actionWarnings,
      middlewareNotRun: report.middlewareNotRun,
      interceptOnLive: {
        config: report.interceptOnLive.config,
        actions: report.interceptOnLive.actions,
      },
      publicClashes: clashes,
      fileClashes: files,
    }
  }
}
