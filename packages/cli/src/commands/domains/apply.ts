import { BaseCommand } from '../../base.ts'
import { appliedFields, applyDomains, needDomains } from '../../support/domains.ts'
import { siteConfig } from '../../support/site.ts'

export default class DomainsApply extends BaseCommand {
  static override summary = 'apply domains.ts here, as a boot does'
  static override audit = {
    category: 'settings',
    action: 'ApplyDomains',
    entityType: 'Domain',
  } as const
  static override access = 'site' as const
  static override section = 'pages' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'bounded',
    outputFields: appliedFields,
    errors: ['refused'],
  } as const

  async run() {
    await this.parse(DomainsApply)
    const config = await siteConfig()
    await needDomains(config, 'apply')
    return applyDomains(this, config)
  }
}
