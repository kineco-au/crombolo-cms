import { BaseCommand } from '../../base.ts'
import { workspaceFlag } from '../../support/in-workspace.ts'
import { profileFlags } from '../../support/remote.ts'
import { fieldLines, SEO_FIELDS, seoJson, seoOutputFields, withSeo } from '../../support/seo.ts'

/** The site-wide search and sharing values, and where each comes from (story 360). */
export default class SeoShow extends BaseCommand {
  static override summary =
    'the values every page falls back to, the robots file and the not-found page'
  static override description =
    "Each value is saved on the site, from its configuration, or the default. A value saved here stays with this site's database; the configuration travels with the code."
  static override examples = [
    '<%= config.bin %> seo show',
    '<%= config.bin %> seo show --profile production -o json',
  ]
  static override flags = { workspace: workspaceFlag, ...profileFlags }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    outputFields: seoOutputFields,
    errors: ['auth', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(SeoShow)
    return withSeo(this, flags, async (site) => {
      const settings = await site.show()
      const where = site.where(settings.workspace)
      this.say(where)
      for (const field of SEO_FIELDS.filter((f) => f !== 'robotsTxt'))
        for (const line of fieldLines(settings, field)) this.say(line)
      this.say()
      for (const line of fieldLines(settings, 'robotsTxt')) this.say(line)
      return { where, ...seoJson(settings) }
    })
  }
}
