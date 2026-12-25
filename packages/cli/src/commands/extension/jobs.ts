import { BaseCommand } from '../../base.ts'
import { hostedOrHere } from '../../profiles/choose.ts'
import { withLocalBundles } from '../../support/bundles.ts'
import {
  extensionJobFields,
  extensionJobLine,
  remoteExtensionJobs,
} from '../../support/extension-jobs.ts'
import { profileFlags } from '../../support/remote.ts'

export default class ExtensionJobs extends BaseCommand {
  static override summary =
    "the installs, upgrades and removals the site's host is carrying out, and how the last ones ended"
  static override description =
    'Where the Marketplace installs through the host (`installsThrough` in crombolo.config.ts), each extension has its latest: who asked and when, what the host last said, and why one was refused or failed.'
  static override examples = [
    '<%= config.bin %> extension jobs',
    '<%= config.bin %> extension jobs --profile production',
  ]
  static override flags = profileFlags
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    outputFields: [
      { name: 'items', type: 'array', items: { type: 'object', fields: extensionJobFields } },
    ],
    errors: ['usage', 'auth', 'refused', 'not_found', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(ExtensionJobs)
    const site = hostedOrHere(flags)
    const items = site
      ? await (await remoteExtensionJobs(site, 'show what its host is installing')).list()
      : await withLocalBundles((admin) => admin.jobs())
    if (items.length === 0) this.say('Nothing is under way.')
    for (const job of items) this.say(`  ${extensionJobLine(job)}`)
    return { items }
  }
}
