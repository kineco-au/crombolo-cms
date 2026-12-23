/** `bundle disable` and `bundle enable` (stories 225, 241): one command, either way. */
import { type FormUsingExtension, formsStop } from '@crombolo/server'
import { Args, Flags } from '@oclif/core'
import { CliError } from '../errors.ts'
import { hostedOrHere, type ProfileFlagValues } from '../profiles/choose.ts'
import { cliActor, remoteBundles, withLocalBundles } from './bundles.ts'
import { confirm } from './prompt.ts'
import { profileFlags } from './remote.ts'
import type { Io } from './site.ts'

export const switchArgs = {
  name: Args.string({ required: true, description: 'the bundle id or its package name' }),
}

export const switchFlags = profileFlags

/** Turning one off asks where the site's forms use it. */
export const disableFlags = {
  ...profileFlags,
  yes: Flags.boolean({ summary: "go ahead without being asked, where the site's forms use it" }),
}

export const switchSpec = {
  effects: 'idempotent',
  cardinality: 'single',
  outputFields: [
    { name: 'name', type: 'string' },
    { name: 'on', type: 'boolean' },
    { name: 'remote', type: 'string', nullable: true },
  ],
  errors: ['not_found', 'auth', 'refused', 'unavailable'],
} as const

export const disableSpec = {
  ...switchSpec,
  confirmationBypassArg: '--yes',
  outputFields: [
    ...switchSpec.outputFields,
    {
      name: 'forms',
      type: 'array',
      items: { type: 'object' },
      description: 'the forms that use its fields, and take no more entries without it',
    },
  ],
  errors: [...switchSpec.errors, 'confirmation_required'],
} as const

/** The forms of a site that use an extension's fields, by its id or its package name. */
export async function formsWith(
  name: string,
  flags: ProfileFlagValues,
): Promise<FormUsingExtension[]> {
  const site = hostedOrHere(flags)
  const { items } = await (site
    ? (await remoteBundles(site)).installed()
    : withLocalBundles((admin) => admin.installed()))
  return items.find((item) => item.packageName === name || item.id === name)?.forms ?? []
}

/** Names the forms that stop without an extension, and asks; nothing where there are none. */
export async function askOfForms(
  io: Io,
  name: string,
  forms: readonly FormUsingExtension[],
  yes: boolean,
): Promise<void> {
  if (forms.length === 0) return
  io.say(`  forms    ${formsStop(forms)}`)
  if (!yes)
    await confirm(`Turn off ${name}? (y/N)`, {
      bypass: '--yes',
      declined: 'Nothing was turned off.',
    })
}

export async function switchBundle(
  io: Io,
  name: string,
  flags: ProfileFlagValues,
  enabled: boolean,
) {
  const site = hostedOrHere(flags)
  const outcome = site
    ? await (await remoteBundles(site)).setEnabled(name, enabled)
    : await withLocalBundles((admin) => admin.setEnabled(cliActor(), name, enabled))
  if (!outcome.ok) throw new CliError('not_found', outcome.message)
  io.say(`  ${outcome.message}`)
  return { name, on: outcome.on ?? enabled, remote: site?.name ?? null }
}
