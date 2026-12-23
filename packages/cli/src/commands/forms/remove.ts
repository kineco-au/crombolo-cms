import { join } from 'node:path'
import type { SiteForm } from '@crombolo/core'
import { componentSources, formUsers } from '@crombolo/server'
import { Args } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import {
  commitFormEdit,
  findForm,
  formEditFlags,
  formEditSpec,
  formUsage,
  siteFormOf,
  siteForms,
} from '../../support/form-edit.ts'
import { siteConfig } from '../../support/site.ts'
import { commitFileEdits, localOnly } from '../../support/type-edit.ts'
import { needSchemaDir } from '../../support/types.ts'

/** A form removed (story 251); refused while a page or a Library form uses it. */
export default class FormsRemove extends BaseCommand {
  static override summary = 'remove a form no page or Library form uses'
  static override description =
    'Refused while a page picks it, a component draws it or a Library form is made from it, saying which. Its entries are kept.'
  static override examples = ['<%= config.bin %> forms remove oldSurvey']
  static override args = { alias: Args.string({ required: true, description: "the form's alias" }) }
  static override flags = { ...formEditFlags }
  static override access = 'site' as const
  static override section = 'types' as const
  static override spec = formEditSpec

  async run() {
    const { args, flags } = await this.parse(FormsRemove)
    const config = await siteConfig()
    needSchemaDir(config)
    const component = siteFormOf(siteForms(config), args.alias)
    if (component) return this.component(config, component, flags)
    const found = await findForm(args.alias)
    const used = await formUsage(found.config, found.form)
    if (used && (used.pages > 0 || used.libraryForms > 0))
      throw new CliError('refused', `"${found.form.name}" is in use, so it was not removed.`, {
        details: [
          `${used.pages} page(s) pick it`,
          `${used.libraryForms} Library form(s) are made from it`,
        ],
        hint: 'Pick another form on those pages, and remove its Library forms, first.',
      })
    return commitFormEdit(
      this,
      found,
      { ok: true, form: null },
      [`The form "${found.form.name}" (${found.form.alias}) is removed; its entries are kept.`],
      flags,
    )
  }

  /** A form that is a component (story 741): its file goes, unless something draws it. */
  private async component(
    config: Awaited<ReturnType<typeof siteConfig>>,
    form: SiteForm,
    flags: Parameters<typeof localOnly>[0],
  ) {
    const pages = (await formUsage(config, form))?.pages ?? 0
    const drawn = formUsers(componentSources(config.componentsDir), form.file)
    if (pages > 0 || drawn.length > 0)
      throw new CliError('refused', `"${form.name}" is in use, so it was not removed.`, {
        details: [
          ...(pages > 0 ? [`${pages} page(s) pick it`] : []),
          ...drawn.map((path) => `components/${path} draws it`),
        ],
        hint: 'Take it out of those first.',
      })
    return commitFileEdits(
      this,
      {
        config,
        alias: form.alias,
        edits: [{ file: join(config.componentsDir, ...form.file.split('/')), next: null }],
      },
      [`The form "${form.name}" (${form.alias}) is removed; its entries are kept.`],
      localOnly(flags),
    )
  }
}
