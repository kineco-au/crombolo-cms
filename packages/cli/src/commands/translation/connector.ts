import { BaseCommand } from '../../base.ts'
import { whereField } from '../../support/site-flags.ts'
import { needsService, onTranslation, translationFlags } from '../../support/translation.ts'

interface ServiceLanguages {
  service: {
    name: string
    languages: { from: string[]; to: string[]; pairs?: Array<{ from: string; to: string }> } | null
    to: string[]
    problem?: string
  } | null
  site: Array<{ isoCode: string; name: string; from: boolean; to: boolean }>
}

const list = (items: string[]) => (items.length > 0 ? items.join(', ') : 'none')

export default class TranslationConnector extends BaseCommand {
  static override summary = 'the translation service jobs can be sent to, and its languages'
  static override description =
    'Names the service crombolo.config.ts names as `translation`, the languages it translates from and into, and which of the site’s languages it takes. A site that names none says so.'
  static override examples = ['<%= config.bin %> translation connector']
  static override flags = { ...translationFlags }
  static override access = 'site' as const
  static override section = 'content' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    outputFields: [
      whereField,
      {
        name: 'service',
        type: 'object',
        nullable: true,
        description: 'the service named; null when the site names none',
        fields: [
          { name: 'name', type: 'string' },
          {
            name: 'languages',
            type: 'object',
            nullable: true,
            description: 'what it translates between, as it says; null when it could not be asked',
            fields: [
              { name: 'from', type: 'array', items: { type: 'string' } },
              { name: 'to', type: 'array', items: { type: 'string' } },
            ],
          },
          {
            name: 'to',
            type: 'array',
            items: { type: 'string' },
            description: 'the site’s languages it translates into from the default one',
          },
          {
            name: 'problem',
            type: 'string',
            nullable: true,
            description: 'why its languages could not be read',
          },
        ],
      },
      {
        name: 'site',
        type: 'array',
        description: 'each of the site’s languages, and whether the service takes it',
        items: {
          type: 'object',
          fields: [
            { name: 'isoCode', type: 'string' },
            { name: 'name', type: 'string' },
            { name: 'from', type: 'boolean' },
            { name: 'to', type: 'boolean' },
          ],
        },
      },
    ],
    errors: ['auth', 'refused', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(TranslationConnector)
    return onTranslation(this, flags, async (site) => {
      needsService(site)
      const found = await site.json<ServiceLanguages>('GET', 'translation/service')
      const service = found.service
      if (!service) {
        this.say('  No translation service is named: jobs go out as files.')
        return found
      }
      this.say(`  ${service.name}`)
      if (service.problem) this.say(`  Its languages could not be read: ${service.problem}`)
      for (const language of found.site)
        this.say(
          `    ${language.isoCode}  ${language.name}: ${
            language.from && language.to
              ? 'from and into'
              : language.from
                ? 'from only'
                : language.to
                  ? 'into only'
                  : 'not offered'
          }`,
        )
      if (service.languages) {
        this.say(`  From: ${list(service.languages.from)}`)
        this.say(`  Into: ${list(service.languages.to)}`)
      }
      return found
    })
  }
}
