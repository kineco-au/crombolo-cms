import { Args } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { hostedOrHere } from '../../profiles/choose.ts'
import { cliActor, withLocalBundles } from '../../support/bundles.ts'
import { remoteExtensionJobs } from '../../support/extension-jobs.ts'
import { profileFlags } from '../../support/remote.ts'

export default class ExtensionGiveUp extends BaseCommand {
  static override summary =
    "give up on an install, upgrade or removal the site's host has stopped answering about"
  static override description =
    'Only while the host does not answer. An install that arrives later stays off; an extension that was being removed stays off, with its data kept. On a hosted site it needs what `extension install` needs there.'
  static override examples = [
    '<%= config.bin %> extension give-up @acme/shop',
    '<%= config.bin %> extension give-up shop --profile production',
  ]
  static override args = {
    name: Args.string({ required: true, description: 'the extension id or its package name' }),
  }
  static override flags = profileFlags
  static override access = 'site' as const
  static override section = 'settings' as const
  static override adminOnly = true
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'name', type: 'string' },
      { name: 'job', type: 'string', nullable: true },
      { name: 'remote', type: 'string', nullable: true },
    ],
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ExtensionGiveUp)
    const site = hostedOrHere(flags)
    const outcome = site
      ? await (await remoteExtensionJobs(site, 'give up on an install')).giveUp(args.name)
      : await withLocalBundles((admin) => admin.giveUp(cliActor(), args.name))
    if (!outcome.ok)
      throw new CliError(
        (outcome as { status?: number }).status === 404 ? 'not_found' : 'conflict',
        outcome.message,
      )
    this.say(`  ${outcome.message}`)
    return { name: args.name, job: outcome.job?.job ?? null, remote: site?.name ?? null }
  }
}
