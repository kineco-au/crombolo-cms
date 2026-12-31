import { extensionSettingsFile, runInWorkspace, workspaceIfOpen } from '@crombolo/server'
import { Args } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { hostedOrHere } from '../../profiles/choose.ts'
import { signedInPerson } from '../../support/acting.ts'
import { cliActor, remoteBundles, withLocalBundles } from '../../support/bundles.ts'
import { workspaceHere } from '../../support/in-workspace.ts'
import { kindFlags, settingWhere } from '../../support/kinds.ts'
import { profileFlags } from '../../support/remote.ts'
import { opensNew, type WorkspaceFlagValues, workspaceNamed } from '../../support/workspace-name.ts'

interface Setting {
  key: string
  label: string
  type: 'text' | 'number' | 'boolean' | 'choice'
  value: unknown
  locked: boolean
  secret?: boolean
}

/** A value typed at the command line, as its setting holds it. */
function typedValue(setting: Setting, text: string): unknown {
  if (text === '') return null
  if (setting.type === 'number') return Number(text)
  if (setting.type === 'boolean') return text === 'true' || text === 'yes'
  return text
}

/** An installed extension's settings (story 310): read them, or set those the config does not lock, here or on another site. */
export default class ExtensionSettings extends BaseCommand {
  static override summary =
    "read an installed extension's settings, or set them, here or on another site"
  static override description =
    "With no key=value, lists its settings and where each comes from. A setting the site's config sets under `extensions` is locked; the rest are kept in the site's database. `key=` takes one back to its default. A saved change starts the extension again with it on every server, with no restart of the site; one the site's config imports waits for `crombolo restart`. A site that takes its content by change takes secret settings only; on a hosted site setting them needs \"Install code on this site\"."
  static override examples = [
    '<%= config.bin %> extension settings @crombolo/simple-redirects',
    '<%= config.bin %> extension settings @crombolo/simple-redirects section=content',
    '<%= config.bin %> extension settings @acme/crm apiKey=… --profile production',
  ]
  static override strict = false
  static override args = {
    name: Args.string({ required: true, description: 'the package name, or its bundle id' }),
  }
  static override flags = { ...profileFlags, ...kindFlags }
  static override workspaceUse = 'asks' as const
  static override access = 'site' as const
  static override section = 'settings' as const
  static override adminOnly = true
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [{ name: 'settings', type: 'array', items: { type: 'object' } }],
    errors: ['refused', 'not_found', 'usage', 'auth', 'unavailable'],
  } as const

  async run() {
    const { args, argv, flags } = await this.parse(ExtensionSettings)
    const pairs = (argv as string[]).slice(1)
    const site = hostedOrHere(flags)
    if (site) {
      const remote = await remoteBundles(site)
      return this.#settings(
        async () =>
          (
            await remote.installed(
              await remote.placeOf(flags.workspace, { reading: pairs.length === 0, dryRun: true }),
            )
          ).items,
        async (id, values) =>
          remote.setSettings(id, values, await remote.placeOf(flags.workspace, {})),
        args.name,
        pairs,
        flags,
      )
    }
    return withLocalBundles((admin, _siteDir, here) =>
      this.#settings(
        async () => {
          const { workspace } = flags
          const options = { reading: true }
          const named =
            workspace === undefined || (pairs.length > 0 && opensNew())
              ? await workspaceIfOpen(here.db, workspace, signedInPerson())
              : await workspaceHere(here.db, here.config, workspace, options)
          const read = () => admin.installed()
          return (await (named ? runInWorkspace(named, read) : read())).items
        },
        async (id, values) =>
          (
            await settingWhere(
              here.db,
              here.config,
              flags,
              { key: extensionSettingsFile(id), name: id },
              () => admin.setSettings(cliActor(), id, values),
            )
          ).value,
        args.name,
        pairs,
        flags,
      ),
    )
  }

  async #settings(
    items: () => Promise<Array<{ id: string; packageName: string; settings?: unknown[] }>>,
    save: (
      id: string,
      values: Record<string, unknown>,
    ) => Promise<{ ok: boolean; message: string }>,
    name: string,
    pairs: string[],
    flags: WorkspaceFlagValues,
  ) {
    const asked = { reading: pairs.length === 0, command: this.id ?? '', argv: this.argv }
    if (asked.reading) await this.readIn(flags)
    const item = (await items()).find(
      (candidate) => candidate.packageName === name || candidate.id === name,
    ) as { id: string; settings?: Setting[] } | undefined
    if (!item) this.fail('not_found', `No installed extension is called "${name}".`)
    const settings = item.settings ?? []
    if (pairs.length === 0) {
      this.changedNothing = true
      if (settings.length === 0) this.say('  It has no settings.')
      for (const setting of settings)
        this.say(
          `  ${setting.key.padEnd(16)} ${JSON.stringify(setting.value)}${setting.locked ? '  (set in the config)' : ''}  ${setting.label}`,
        )
      return { settings }
    }
    const values: Record<string, unknown> = {}
    for (const pair of pairs) {
      const eq = pair.indexOf('=')
      if (eq < 1) this.fail('usage', `"${pair}" is not key=value.`)
      const key = pair.slice(0, eq)
      const setting = settings.find((candidate) => candidate.key === key)
      if (!setting) this.fail('usage', `It has no setting "${key}".`)
      values[key] = typedValue(setting, pair.slice(eq + 1))
    }
    // A secret stays the site's own, so one alone is saved there at once.
    const held = settings.some(({ key, secret }) => key in values && !secret)
    if (held) {
      const named = workspaceNamed(flags, asked)
      this.workIn(named)
      flags.workspace = named.workspace
    }
    const outcome = await save(item.id, values)
    if (!outcome.ok) throw new CliError('refused', outcome.message)
    this.say(`  ${outcome.message}`)
    return {
      settings: ((await items()).find((i) => i.id === item.id)?.settings ?? []) as Setting[],
    }
  }
}
