import type {
  BundleAdmin,
  ExtensionJobView,
  InstalledBundles,
  UpgradeChanges,
} from '@crombolo/server'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { hostedOrHere, profileArg } from '../../profiles/choose.ts'
import { acceptFlag } from '../../support/accept.ts'
import { cliActor, newerLine, remoteBundles, withLocalBundles } from '../../support/bundles.ts'
import { followExtensionJob, waitFlag } from '../../support/extension-jobs.ts'
import { confirm } from '../../support/prompt.ts'
import { profileFlags } from '../../support/remote.ts'

type Listed = InstalledBundles['items'][number]

/** What an upgrade grants: what the installed version was granted, which a newer one must not exceed. */
const grantOf = (item: Listed): string[] =>
  item.granted ? item.permissions.map((entry) => entry.permission) : []

export default class ExtensionUpgrade extends BaseCommand {
  static override summary =
    'install a newer version of an installed extension, here or on another site'
  static override description =
    "Before it runs, it names what the upgrade replaces that this site changed since the extension was installed: each page it ships edited here, each content, media or data type it ships changed here, and each field the site added to one, whose values go with it. Then it asks, unless --yes. The upgrade takes the extension's own pages and types from the new version, and touches nothing else of the site. It grants the new version what the installed one was granted: one that asks for more is refused, and is installed with `crombolo extension install --grant`. On a hosted site it needs what `extension install` needs there, and waits for the site's host as that does."
  static override examples = [
    '<%= config.bin %> extension upgrade @acme/shop',
    '<%= config.bin %> extension upgrade @acme/shop --version 2.1.0 --yes',
    '<%= config.bin %> extension upgrade @acme/shop --profile production',
  ]
  static override args = {
    name: Args.string({ required: true, description: 'the installed package name' }),
  }
  static override flags = {
    accept: acceptFlag,
    version: Flags.string({
      summary: 'the version to install; the newest the site can run otherwise',
      helpValue: '<v>',
    }),
    yes: Flags.boolean({ summary: 'go ahead without being asked' }),
    ...profileFlags,
    ...waitFlag,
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
      { name: 'version', type: 'string', nullable: true },
      { name: 'replaces', type: 'integer' },
      { name: 'restartPending', type: 'boolean' },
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
    const { args, flags } = await this.parse(ExtensionUpgrade)
    const site = hostedOrHere(flags)
    const remote = site ? await remoteBundles(site) : undefined
    const read = async (): Promise<{
      item?: Listed
      changes?: UpgradeChanges
      offer?: Awaited<ReturnType<BundleAdmin['inspect']>>
    }> => {
      const items = remote
        ? (await remote.installed()).items
        : await withLocalBundles(async (admin) => (await admin.installed()).items)
      const item = items.find((i) => i.packageName === args.name || i.id === args.name)
      if (!item || flags.version === item.version) return { item }
      const offer = remote
        ? await remote.offer(item.packageName, flags.version)
        : await withLocalBundles((admin) => admin.inspect(item.packageName, flags.version))
      if (offer && !offer.ok) throw new CliError('refused', offer.message)
      const changes = remote
        ? await remote.upgradePreview(item.packageName)
        : await withLocalBundles((admin) => admin.upgradePreview(item.packageName))
      return { item, ...(offer ? { offer } : {}), ...(changes ? { changes } : {}) }
    }
    const { item, changes, offer } = await read()
    if (!item)
      throw new CliError(
        'not_found',
        `No extension called ${args.name} is installed${site ? ` on ${site.name}` : ''}.`,
        {
          hint: 'Install it with `crombolo extension install`.',
        },
      )
    if (flags.version && flags.version === item.version)
      throw new CliError('usage', `${item.packageName}@${item.version} is the version installed.`)
    const newer = offer?.ok ? offer.newer : undefined
    // The version named here is the one installed; a site too old to say chooses its own.
    const version = offer?.ok ? offer.version : flags.version
    // One asked for may be older than the one installed; one chosen never is.
    if (
      offer?.ok &&
      (offer.version === item.version ||
        (!flags.version && Bun.semver.order(offer.version, item.version) < 0))
    ) {
      this.changedNothing = true
      this.say(`  ${item.packageName}@${item.version} is the version installed.`)
      if (newer) this.say(newerLine(newer))
      return {
        name: item.packageName,
        version: item.version,
        replaces: 0,
        restartPending: false,
        remote: site?.name ?? null,
      }
    }
    this.say(
      `  upgrades ${item.packageName} from ${item.version}${version ? ` to ${version}` : ''}${site ? ` on ${site.name}` : ''}`,
    )
    if (newer) this.say(newerLine(newer))
    const lines = changes?.lines ?? []
    const replacing =
      (changes?.pages.length ?? 0) + (changes?.types.length ?? 0) + (changes?.fields.length ?? 0)
    for (const line of lines) this.say(`  ${replacing > 0 ? 'replaces ' : ''}${line}`)
    if (!flags.yes)
      await confirm(`Upgrade ${item.packageName}? (y/N)`, {
        bypass: '--yes',
        declined: 'Nothing was upgraded.',
      })
    const request = {
      name: item.packageName,
      version,
      grant: grantOf(item),
      applyContent: true,
    }
    const outcome = remote
      ? await remote.install(request)
      : await withLocalBundles((admin) => admin.install(cliActor(), request))
    if (!outcome.ok) {
      const granted = new Set(request.grant ?? [])
      const asked = outcome as { needsGrant?: boolean; permissions?: { permission: string }[] }
      const more = asked.needsGrant
        ? (asked.permissions ?? []).map((p) => p.permission).filter((p) => !granted.has(p))
        : []
      if (more.length > 0)
        throw new CliError(
          'refused',
          `${item.packageName} now asks for more than it was granted: ${more.join(', ')}.`,
          {
            hint: `crombolo extension install ${item.packageName} ${[...granted, ...more].map((p) => `--grant ${p}`).join(' ')}`,
          },
        )
      throw new CliError('refused', outcome.message)
    }
    this.say(`  ${outcome.message}`)
    const started = (outcome as { job?: ExtensionJobView }).job
    const job = site && started && (await followExtensionJob(this, site, started, flags.timeout))
    const content = (outcome as { content?: { message: string } }).content
    if (content) this.say(`  ${content.message}`)
    if (outcome.restartPending)
      this.say(`  Not live until \`crombolo restart${site ? profileArg(site) : ''}\`.`)
    return {
      name: item.packageName,
      version: job?.version ?? outcome.dependency?.version ?? version ?? null,
      replaces: replacing,
      restartPending: outcome.restartPending === true,
      remote: site?.name ?? null,
    }
  }
}
