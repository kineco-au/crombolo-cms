/**
 * A members file (story 477) or users file (479) to and from a hosted site, through its
 * `members-file` or `users-file` routes.
 */

import { CliError } from '../errors.ts'
import type { ProfileFlagValues } from '../profiles/choose.ts'
import { hostedOrHere } from '../profiles/choose.ts'
import type { RemoteClient } from '../remote/client.ts'
import { connectSite, needEnvironment } from './remote.ts'

/** The hosted site the flags name, ready for its people-file routes; undefined for this one. */
export async function peopleFileRemote(
  kind: 'members' | 'users',
  flags: ProfileFlagValues,
): Promise<{ client: RemoteClient; base: string } | undefined> {
  const remote = hostedOrHere(flags)
  if (!remote) return undefined
  const { client, discovery, environment } = await connectSite(remote)
  if (!(discovery.capabilities ?? []).includes(`${kind}-file`))
    throw new CliError('unavailable', `That site takes no ${kind} file.`, {
      hint: `It runs a Crombolo from before ${kind} files: upgrade it first.`,
    })
  return { client, base: `environments/${needEnvironment(environment, discovery)}/${kind}-file` }
}

/** The hosted site the flags name, ready for its members-file routes; undefined for this one. */
export const membersFileRemote = (flags: ProfileFlagValues) => peopleFileRemote('members', flags)
