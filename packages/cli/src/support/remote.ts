/** What the commands that reach a hosted site share: the flags, the connection, the browser. */

import { type UserKeychain, userKeychain } from '@crombolo/server/remote-credentials'
import { setting } from '@crombolo/server/settings'
import { Flags } from '@oclif/core'
import { CliError } from '../errors.ts'
import { type HostedSite, hostedSite, type SiteChoice } from '../profiles/choose.ts'
import { addProfile, profileNamed } from '../profiles/profiles-file.ts'
import { openable } from '../remote/addresses.ts'
import { ciIdentityToken, ciTokenSource, inCiWithIdentity } from '../remote/ci.ts'
import { type Discovery, discover, RemoteAnswersAs, RemoteClient } from '../remote/client.ts'

let shared: UserKeychain | undefined

/** Where this person's sign-ins are kept: the keychain, or the credentials file without one. */
export const keychain = (): UserKeychain => {
  shared ??= userKeychain()
  return shared
}

const gone = Flags.string({ summary: 'gone: --profile names the site', hidden: true })

/** `--profile` and `--env`, for a command that acts here or on another site. */
export const profileFlags = {
  profile: Flags.string({
    summary: 'act on the site this profile names, rather than this one',
    helpValue: '<name>',
  }),
  env: Flags.string({ summary: "a hosted site's environment", helpValue: '<id>' }),
  remote: gone,
}

/** `--profile` for a command that always acts on a hosted site: `default` when left out. */
export const hostedFlags = {
  profile: Flags.string({
    summary: 'the hosted site, by its profile; the default profile when left out',
    helpValue: '<name>',
  }),
  remote: gone,
}

/**
 * One exchanged token per remote for the whole command, however many times it
 * connects: a remote takes each identity token once, and GitLab gives a job a
 * single one, so a deploy's check, apply and restart must share what it bought.
 */
const ciSources = new Map<string, ReturnType<typeof ciTokenSource>>()

function ciTokensFor(discovery: Discovery) {
  const origin = new URL(discovery.api).origin
  let source = ciSources.get(origin)
  if (!source) {
    source = ciTokenSource(discovery, (audience) => ciIdentityToken(audience))
    ciSources.set(origin, source)
  }
  return source
}

/**
 * Opens an address a remote gave, only when it is on that remote's own origin (story
 * 491): anything else stays printed, for the person to read and open themselves.
 */
export function openInBrowser(given: string, remote: string, disabled: boolean): void {
  if (disabled) return
  const url = openable(given, remote)
  if (!url) return
  const opener =
    process.platform === 'darwin'
      ? ['open']
      : process.platform === 'win32'
        ? ['cmd', '/c', 'start', '']
        : ['xdg-open']
  try {
    Bun.spawn([...opener, url], { stdout: 'ignore', stderr: 'ignore' })
  } catch {
    // Printed already; opening it is a convenience.
  }
}

/** The command that saves which host a profile's address answers as. */
export const pinCommand = (name: string, url: string, host: string) =>
  `crombolo profile add ${name} ${url} --answers-as ${host} --force`

/** What is said when an address answers as another host and nobody can be asked. */
export function answersAsRefusal(
  site: Pick<HostedSite, 'name' | 'url' | 'profile'>,
  host: string,
): CliError {
  const asked = new URL(site.url)
  return new CliError(
    'refused',
    `${asked.host} answers as ${host}, which is another host, so nothing was sent to either.`,
    {
      hint: site.profile
        ? `If ${host} is this site, save that once and it is taken from then on:\n  ${pinCommand(site.name, asked.origin, host)}`
        : `If ${host} is this site, set CROMBOLO_PROFILE_URL to ${asked.protocol}//${host} instead.`,
    },
  )
}

/** Asks whether the other host is the site; anything but yes is no. */
async function confirmedHost(asked: string, host: string): Promise<boolean> {
  process.stderr.write(
    `${asked} answers as ${host}, which is another host.\nYour sign-in for this site would be sent there. Is ${host} this site? [y/N] `,
  )
  for await (const line of console) return /^y(es)?$/i.test(line.trim())
  return false
}

/**
 * A hosted site's discovery, from the one host trusted for it (story 484). An address
 * answering as another host is put to a person at a terminal once and saved in its
 * profile; with nobody to ask it is refused, with the command that saves it.
 */
export async function discoverSite(
  site: HostedSite,
  options: {
    http?: typeof fetch
    ask?: (asked: string, host: string) => Promise<boolean>
    /** The profiles file the answer is saved in; the person's own by default. */
    file?: string
  } = {},
): Promise<Discovery> {
  try {
    return await discover(site.url, options.http ?? fetch, site.answersAs)
  } catch (error) {
    if (!(error instanceof RemoteAnswersAs)) throw error
    // Asked only at a terminal. Not `prompt.ts`'s test: the plugin loads this file, and none of the commands.
    const ask = options.ask ?? (process.stdin.isTTY === true ? confirmedHost : undefined)
    // Only a profile can keep the answer; an address from the environment is set right there.
    if (!ask || !site.profile || site.answersAs) throw answersAsRefusal(site, error.host)
    if (!(await ask(new URL(site.url).host, error.host)))
      throw new CliError('refused', `Nothing was sent to ${error.host}.`)
    const profile = profileNamed(site.name, options.file)
    if ('url' in profile) addProfile({ ...profile, answersAs: error.host }, options.file)
    return discover(site.url, options.http ?? fetch, error.host)
  }
}

/**
 * The hosted site chosen, signed in or not, with the environment it goes to.
 * A folder, or nothing chosen, is refused: this needs a hosted site.
 */
export async function connectSite(
  choice: SiteChoice | undefined,
  options: { mayDefault?: boolean } = {},
) {
  const site: HostedSite = hostedSite(choice, options)
  const discovery = await discoverSite(site)
  // A command-line token first, as the most explicit (story 351); then, in a CI job
  // that can prove who it is, that identity; on a person's machine, their sign-in.
  const token = setting('CROMBOLO_TOKEN')?.trim() || undefined
  const client = new RemoteClient(
    discovery,
    keychain(),
    fetch,
    token ? async () => token : inCiWithIdentity() ? ciTokensFor(discovery) : undefined,
    `crombolo login${site.profile ? ` --profile ${site.name}` : ''}`,
    token !== undefined,
  )
  const environment =
    site.environment ??
    (discovery.environments.length === 1 ? discovery.environments[0]?.id : undefined)
  return { site, discovery, client, environment }
}

/** The environment, or a usage error naming the ones there are. */
export function needEnvironment(
  environment: string | undefined,
  discovery: { environments: { id: string }[] },
): string {
  if (environment) return environment
  throw new CliError('usage', 'Which environment?', {
    hint: `Pass --env with one of: ${discovery.environments.map((e) => e.id).join(', ')}.`,
  })
}
