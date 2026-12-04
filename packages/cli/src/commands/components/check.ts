import {
  checkComponents,
  duplicateTemplates,
  fileClashes,
  publicClashes,
  templatesIn,
} from '@crombolo/server'
import { BaseCommand } from '../../base.ts'
import { declaredTypes, gapLine, publicClashLine, typeTemplates } from '../../support/components.ts'
import { here } from '../../support/describe.ts'
import { siteConfig } from '../../support/site.ts'

/**
 * A view is loaded when a request renders it, so one that does not compile is a
 * 500 waiting for a visitor. This is that failure brought forward.
 */
export default class ComponentsCheck extends BaseCommand {
  static override summary = 'compile every component, and report a template that draws no page type'
  static override description = 'Exits 20 when a component does not compile or type-check.'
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
        name: 'orphanBlocks',
        type: 'array',
        items: { type: 'string' },
        description: 'components under blocks/ whose name is no element type',
      },
      {
        name: 'gaps',
        type: 'array',
        items: { type: 'object' },
        description: 'the gaps marked in templates, which are never a problem',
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
    const report = await checkComponents({
      componentsDir: config.componentsDir,
      siteDir: config.siteDir,
      declaredComponents: [...typeTemplates(config).keys()],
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
    // A block component renders an element type's blocks by its name; one that
    // names none is never used, which is worth saying but breaks nothing.
    const elements = new Set(
      declaredTypes(config)
        .filter((type) => type.isElement)
        .map((type) => type.alias),
    )
    const orphanBlocks = report.components
      .map((component) => component.alias)
      .filter(
        (alias) => alias.startsWith('blocks/') && !elements.has(alias.split('/').at(-1) ?? ''),
      )
    for (const alias of orphanBlocks)
      this.say(
        `  [warn]   components/${alias}.tsx renders blocks of "${alias.slice(7)}", which is no element type`,
      )
    // A page type's template is the file of its name (story 498): one under pages/ of
    // another name draws nothing, and two of one name leave only the first drawing.
    const pages = new Set(
      declaredTypes(config)
        .filter((type) => !type.isElement)
        .map((type) => type.alias),
    )
    for (const [type, alias] of templatesIn(config.componentsDir, 'page'))
      if (!pages.has(type))
        this.say(
          `  [warn]   components/${alias}.tsx draws pages of "${type}", which is no page type`,
        )
    for (const { type, aliases } of duplicateTemplates(config.componentsDir, 'page'))
      this.say(
        `  [warn]   "${type}" has ${aliases.length} templates, and components/${aliases[0]}.tsx draws it: ` +
          aliases
            .slice(1)
            .map((alias) => `components/${alias}.tsx`)
            .join(', '),
      )
    for (const gap of report.gaps) this.say(gapLine(gap))
    const clashes = publicClashes({
      publicDir: config.publicDir,
      backOfficePath: config.backOfficePath,
      routes: config.routes,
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
      orphanBlocks,
      gaps: report.gaps,
      publicClashes: clashes,
      fileClashes: files,
    }
  }
}
