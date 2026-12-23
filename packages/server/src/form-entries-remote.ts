/**
 * Story 542: a site's form entries held by the live site. The client is the live site's one
 * (story 545), speaking of form entries; the live side's entries routes (story 547) pass to the
 * other site's `form-entries-held` routes through it, as the person asking, never caching what
 * it says.
 */
import type { Principal } from '@crombolo/api-management/domain'
import { type CromboloConfig, namedLiveSite } from './config.ts'
import type { EntryAccess } from './form-entries-routes.ts'
import { liveFailure } from './live-published.ts'
import {
  actingForPrincipal,
  type ClientWords,
  createMembersClient,
  type MembersClient,
} from './members-remote.ts'

/** The capability a site offers its entries to another under. */
export const FORM_ENTRIES_HELD = 'form-entries-held'

/**
 * Story 744: offered beside it where each entry has its form's own name and words, and one
 * form's entries their columns, whichever way the form was made.
 */
export const FORM_ENTRIES_WORDED = 'form-entries-worded'

/** What Approvals says while the site holding the entries isn't answering. Pure. */
export const entriesNotAnswering = (source: string) =>
  `Form entries are kept at ${source}, which isn't answering.`

export const FORM_ENTRIES_WORDS: ClientWords = {
  what: 'form entries',
  setting: 'liveSite.client',
  notAnswering: entriesNotAnswering,
}

/**
 * The live site's client for its entries, when `liveSite` is set (story 545); undefined
 * otherwise. Over `client` when given, the one client the server keeps for the live site.
 */
export function formEntriesSourceFor(
  config: Pick<CromboloConfig, 'liveSite'>,
  options: { fetch?: typeof fetch; client?: MembersClient } = {},
): MembersClient | undefined {
  const live = namedLiveSite(config)
  if (!live) return undefined
  return (
    options.client?.speaking(FORM_ENTRIES_WORDS) ??
    createMembersClient({
      source: live.address,
      client: live.client,
      fetch: options.fetch,
      timeoutMs: live.timeoutMs,
      words: FORM_ENTRIES_WORDS,
    })
  )
}

/** The headers a passed-on answer keeps. */
const KEPT = ['content-type', 'content-disposition', 'content-length', 'last-modified', 'etag']

/** What the live side says where the live site's release keeps no entries for another site. */
export const entriesNeedNewerRelease = (live: string) =>
  `${live} needs a newer release to show its form entries here`

/**
 * Passes a back-office entries request to the other site, naming `principal`: what they may
 * see and do there is no more than what this site lets them, so a person without sensitive
 * answers here asks for none, and one who may not review here may not there. The answer comes back as the other site gave it; a site not answering,
 * refusing this site's account or on an older release answers as the live side's reads do
 * (`liveFailure`), with `message` in words.
 */
export async function passToSource(
  client: MembersClient,
  request: Request,
  url: URL,
  principal: Principal,
  access: EntryAccess,
  rest: string,
  live = 'The live site',
): Promise<Response> {
  const query: Record<string, string | string[]> = {}
  for (const name of new Set(url.searchParams.keys()))
    if (!['here', 'sensitive', 'manage'].includes(name)) query[name] = url.searchParams.getAll(name)
  if (!access.sensitive) query.sensitive = 'false'
  if (!access.manage) query.manage = 'false'
  const body =
    request.method === 'POST' || request.method === 'PUT'
      ? await request.json().catch(() => ({}))
      : undefined
  try {
    const answer = await client.remote(
      FORM_ENTRIES_WORDED,
      request.method,
      `${FORM_ENTRIES_HELD}${rest ? `/${rest}` : ''}`,
      {
        query,
        ...(body === undefined ? {} : { body }),
        actingFor: actingForPrincipal(principal),
      },
    )
    const headers = new Headers({ 'cache-control': 'no-store' })
    for (const name of KEPT) {
      const value = answer.headers.get(name)
      if (value) headers.set(name, value)
    }
    return new Response(answer.body, { status: answer.status, headers })
  } catch (error) {
    const failed = liveFailure(error, entriesNeedNewerRelease(live))
    if (!failed) throw error
    const said = (await failed.json()) as { code: string; title: string }
    return Response.json(
      { ...said, message: said.title, unavailable: true },
      { status: failed.status, headers: { 'cache-control': 'no-store' } },
    )
  }
}
