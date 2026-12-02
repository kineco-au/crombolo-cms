/**
 * Story 477: a members file to and from a hosted site, through its `members-file` routes.
 */

import { CliError } from '../errors.ts'
import type { ProfileFlagValues } from '../profiles/choose.ts'
import { hostedOrHere } from '../profiles/choose.ts'
import type { RemoteClient } from '../remote/client.ts'
import { connectSite, needEnvironment } from './remote.ts'

/** The hosted site the flags name, ready for its members-file routes; undefined for this one. */
export async function membersFileRemote(
  flags: ProfileFlagValues,
): Promise<{ client: RemoteClient; base: string } | undefined> {
  const remote = hostedOrHere(flags)
  if (!remote) return undefined
  const { client, discovery, environment } = await connectSite(remote)
  if (!(discovery.capabilities ?? []).includes('members-file'))
    throw new CliError('unavailable', 'That site takes no members file.', {
      hint: 'It runs a Crombolo from before members files: upgrade it first.',
    })
  return { client, base: `environments/${needEnvironment(environment, discovery)}/members-file` }
}
