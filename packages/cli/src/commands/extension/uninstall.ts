import { formsStop } from '@crombolo/server'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { hostedOrHere, profileArg } from '../../profiles/choose.ts'
import { acceptFlag } from '../../support/accept.ts'
import { cliActor, remoteBundles, withLocalBundles } from '../../support/bundles.ts'
import { followExtensionJob, waitFlag } from '../../support/extension-jobs.ts'
import { confirm } from '../../support/prompt.ts'
import { profileFlags } from '../../support/remote.ts'

export default class ExtensionUninstall extends BaseCommand {
  static override summary = 'remove an installed extension, here or on another site'
  static override description =
    'Stops it, forgets its grant and settings, and removes its root, extensions/<id>/, its build and its line in crombolo.extensions.json; one installed as a dependency before 0.61 is removed with `bun remove`. Its data, its tables and its data folder, and the content its install applied are kept unless --drop-data and --drop-content say otherwise, and nothing is backed up first. The forms that use its fields, which take no more entries without it, are named first. It asks before going on, unless --yes. A bundle with a server half changes the code the site loads, which takes effect at `crombolo restart`; a bundle still wired in crombolo.config.ts has to come out of `bundles` too. On a hosted site it needs CROMBOLO_REMOTE_ACCESS=all, "Change a site\'s structure and code" and "Install code on this site"; where that site installs through its host, it waits for the host and says how it ended.'
  static override examples = [
    '<%= config.bin %> extension uninstall @acme/crm',
    '<%= config.bin %> extension uninstall @acme/crm --profile production',
    '<%= config.bin %> extension uninstall @acme/crm --drop-data --drop-content --yes',
  ]
  static override args = {
    name: Args.string({ required: true, description: 'the package name' }),
  }
  static override flags = {
    accept: acceptFlag,
    ...profileFlags,
    ...waitFlag,
    'drop-data': Flags.boolean({
      summary: 'delete its tables and its data folder too, with no backup; kept otherwise',
    }),
    'drop-content': Flags.boolean({
      summary:
        'first take out the content its install applied; nothing is removed if that is refused',
    }),
    'revert-content': Flags.boolean({
      summary: '--drop-content, as it was called before 0.61',
      hidden: true,
    }),
    yes: Flags.boolean({ summary: 'go ahead without being asked' }),
    'no-verify': Flags.boolean({ summary: '--yes, as it was called before 0.109' }),
  }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override adminOnly = true
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    confirmationBypassArg: '--yes',
    outputFields: [
      { name: 'name', type: 'string' },
      { name: 'restartPending', type: 'boolean' },
      { name: 'dataKept', type: 'boolean' },
      {
        name: 'forms',
        type: 'array',
        items: { type: 'object' },
        description: 'the forms that used its fields, and take no more entries',
      },
      { name: 'remote', type: 'string', nullable: true },
    ],
    errors: [
      'usage',
      'refused',
      'auth',
      'not_found',
      'conflict',
      'timeout',
      'unavailable',
      'confirmation_required',
    ],
  } as const

  async run() {
    const { args, flags } = await this.parse(ExtensionUninstall)
    const site = hostedOrHere(flags)
    if (flags['revert-content'])
      this.say(
        '  --revert-content is --drop-content now; it is read as that until a later release.',
      )
    const dropData = flags['drop-data']
    const dropContent = flags['drop-content'] || flags['revert-content']
    const going = [
      'its grant, settings, root and build',
      dropData ? 'its data, with no backup' : '',
      dropContent ? 'the content it added' : '',
    ].filter(Boolean)
    this.say(`  removes  ${going.join(', ')}${site ? ` on ${site.name}` : ''}`)
    if (!dropData)
      this.say('  keeps    its data, in case it is installed again (--drop-data deletes it)')
    // Story 459: its root and the pages under it go to the recycle bin, said before.
    const listed = await (site
      ? remoteBundles(site).then((remote) => remote.installed())
      : withLocalBundles((admin) => admin.installed())
    )
      .then((installed) => installed.items)
      .catch(() => [])
    const { root, forms = [] } =
      listed.find((item) => item.packageName === args.name || item.id === args.name) ?? {}
    if (root) this.say(`  bins     ${root.warning}`)
    if (forms.length > 0) this.say(`  forms    ${formsStop(forms)}`)
    if (!flags.yes && !flags['no-verify'])
      await confirm(`Remove ${args.name}? (y/N)`, {
        bypass: '--yes',
        declined: `Nothing was removed.`,
      })
    const outcome = site
      ? await (await remoteBundles(site)).uninstall(args.name, {
          dropData,
          dropContent,
        })
      : await withLocalBundles((admin) =>
          admin.uninstall(cliActor(), args.name, { dropData, dropContent }),
        )
    if (!outcome.ok) throw new CliError('refused', outcome.message)
    this.say(`  ${outcome.message}`)
    if (site && outcome.job) await followExtensionJob(this, site, outcome.job, flags.timeout)
    if (outcome.restartPending)
      this.say(`  Not live until \`crombolo restart${site ? profileArg(site) : ''}\`.`)
    return {
      name: args.name,
      restartPending: outcome.restartPending === true,
      dataKept: !dropData,
      forms,
      remote: site?.name ?? null,
    }
  }
}
