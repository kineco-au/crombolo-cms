/** A hosted site's files in and out of its media library (story 845), as `media import` and `media export` ask it. */
import { MEDIA_TRANSFER } from '@crombolo/server'
import { CliError } from '../errors.ts'
import type { HostedSite } from '../profiles/choose.ts'
import { problemOf } from '../remote/client.ts'
import { connectSite, needEnvironment } from './remote.ts'

/**
 * Asks a hosted site under its own environment, refused before anything is sent where it is
 * too old. An answer sending us to another address is refused: the sign-in goes with every
 * request, and files are this site's own to give.
 */
export async function transferClient(site: HostedSite, does: string) {
  const { discovery, client, environment } = await connectSite(site)
  if (!discovery.capabilities?.includes(MEDIA_TRANSFER))
    throw new CliError('refused', `This site needs a newer crombolo to ${does}.`, {
      hint: `${discovery.name} has to be upgraded first.`,
    })
  const env = `environments/${needEnvironment(environment, discovery)}`
  const ask = async (path: string, init: RequestInit = {}): Promise<Response> => {
    // Set on `init` itself: a copy of it would read its body before it is sent.
    init.redirect = 'manual'
    const response = await client.api(`${env}/${path}`, init)
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel()
      throw new CliError(
        'refused',
        `${discovery.name} answered with another address, which is not followed.`,
      )
    }
    return response
  }
  const json = async <T>(
    path: string,
    method = 'GET',
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<T> => {
    const response = await ask(path, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    if (!response.ok) throw await problemOf(response)
    return (await response.json()) as T
  }
  return { discovery, ask, json }
}
