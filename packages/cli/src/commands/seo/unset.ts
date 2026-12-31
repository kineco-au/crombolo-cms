import { Args } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { kindFlags } from '../../support/kinds.ts'
import { profileFlags } from '../../support/remote.ts'
import {
  fieldArgDescription,
  fieldJson,
  fieldLines,
  heldByWorkspace,
  sayAside,
  seoField,
  withSeo,
} from '../../support/seo.ts'
import { workspaceNamed } from '../../support/workspace-name.ts'

/** A saved search and sharing value removed, so the configuration or the default applies (story 360). */
export default class SeoUnset extends BaseCommand {
  static override summary =
    'remove a saved value, here or on another site, so the configuration or the default applies'
  static override examples = [
    '<%= config.bin %> seo unset titleSuffix',
    '<%= config.bin %> seo unset titleSuffix --profile production',
  ]
  static override args = {
    field: Args.string({ required: true, description: fieldArgDescription }),
  }
  static override flags = { ...profileFlags, ...kindFlags }
  static override audit = {
    category: 'settings',
    action: 'Save',
    entityType: 'SeoSettings',
  } as const
  static override workspaceUse = 'asks' as const
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    stdoutSchema: {},
    errors: ['usage', 'auth', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(SeoUnset)
    const field = seoField(args.field)
    if (heldByWorkspace(field)) {
      const command = this.id ?? ''
      const named = workspaceNamed(flags, { reading: false, command, argv: this.argv })
      this.workIn(named)
      flags.workspace = named.workspace
    }
    this.auditKey = field
    return withSeo(this, flags, async (site) => {
      this.auditedElsewhere = site.hosted
      const done = await site.change(field, null)
      this.changedNothing = !done.changed
      const where = site.where(done.workspace)
      this.say(where)
      this.say(
        done.changed
          ? `Removed the value saved for ${field}. Now:`
          : `Nothing is saved here for ${field}.`,
      )
      for (const line of fieldLines(done.settings, field)) this.say(line)
      sayAside(this, done)
      return { where, ...fieldJson(done.settings, field) }
    })
  }
}
