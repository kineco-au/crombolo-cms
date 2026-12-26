/**
 * The picture a sign-in service gives of someone (story 868): the address its `picture` claim
 * names, or Microsoft Graph for Entra, which has no such claim. Only over https, never to a
 * private address, and only so large and for so long. docs/operations.md, "Pictures from a
 * sign-in service".
 */
import type { OidcIdentity } from '@crombolo/auth'
import type { IdentityProvider } from './identity-providers.ts'
import { type OutboundOptions, OutboundRefused, pinnedFetch } from './outbound-address.ts'

const GRAPH_PHOTO = 'https://graph.microsoft.com/v1.0/me/photo/$value'
/** What a Microsoft access token must allow for its photo to be read. */
const GRAPH_SCOPE = 'User.Read'
const MAX_BYTES = 5 * 1024 * 1024
const TIMEOUT_MS = 10_000
const MAX_REDIRECTS = 3

/** A provider asked for what a picture needs, for the back office's sign-in alone. */
export function withPictures(provider: IdentityProvider): IdentityProvider {
  const scopes = provider.oidc.scopes ?? []
  if (provider.kind !== 'entra' || provider.pictures === false || scopes.includes(GRAPH_SCOPE))
    return provider
  return { ...provider, oidc: { ...provider.oidc, scopes: [...scopes, GRAPH_SCOPE] } }
}

async function read(response: Response): Promise<Uint8Array> {
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength
    if (size > MAX_BYTES) throw new OutboundRefused('The picture is larger than this site takes.')
    chunks.push(chunk)
  }
  return new Uint8Array(Buffer.concat(chunks))
}

/**
 * The picture, or null where the service has none; undefined where it isn't used at all. Throws
 * where it couldn't be had, which says nothing of whether there is one.
 */
export async function servicePicture(
  provider: IdentityProvider,
  identity: Pick<OidcIdentity, 'claims' | 'tokens'>,
  options: OutboundOptions & { signal?: AbortSignal } = {},
): Promise<Uint8Array | null | undefined> {
  if (provider.pictures === false) return undefined
  const graph = provider.kind === 'entra'
  if (graph && !identity.tokens) return undefined
  const claimed = graph ? GRAPH_PHOTO : identity.claims.picture
  if (typeof claimed !== 'string' || claimed === '') return null
  const { signal: stopped, ...outbound } = options
  const timeout = AbortSignal.timeout(TIMEOUT_MS)
  const signal = stopped ? AbortSignal.any([stopped, timeout]) : timeout
  let url = new URL(claimed)
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (url.protocol !== 'https:') throw new OutboundRefused('A picture is read only over https.')
    const response = await pinnedFetch(
      url,
      {
        headers: {
          accept: 'image/*',
          // The token is for Microsoft alone, so it goes no further than the first address.
          ...(graph && hop === 0 ? { authorization: `Bearer ${identity.tokens?.access}` } : {}),
        },
        signal,
      },
      { ...outbound, allowPrivateAddresses: false },
    )
    const location = response.headers.get('location')
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel()
      url = new URL(location, url)
      continue
    }
    if (response.status === 404) return null
    if (!response.ok) throw new Error(`The picture's address answered ${response.status}.`)
    return read(response)
  }
  throw new Error("The picture's address was moved too many times.")
}
