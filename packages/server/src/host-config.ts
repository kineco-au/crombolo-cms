/** The host a site's config names (story 178), checked; `host-token.ts` signs its tokens. */
import {
  type IdentityProvider,
  type LockedIdentityProviders,
  lockOf,
} from './identity-providers.ts'

/** The installation's host, from `crombolo.config.ts` only. */
export interface HostConfig {
  /** The host service's origin, which every token is addressed to. */
  origin: string
  /** The HS256 key, at least 32 bytes; it both signs and verifies. */
  signingKey: string
  /** Names the key in each token's header, for a host running many installations. */
  keyId: string
  /**
   * The back-office identity provider the host signs people in through (story
   * 372): each token names the person's subject there, as `host_sub` and
   * `host_iss`. It must be locked, so nobody can point it at another issuer.
   */
  provider?: string
}

/** Refuses a `host` that could not be used, naming the field. */
export function checkHost(
  host: HostConfig | undefined,
  providers: readonly IdentityProvider[] = [],
  locked: LockedIdentityProviders = [],
): void {
  if (!host) return
  let url: URL | undefined
  try {
    url = new URL(host.origin)
  } catch {
    url = undefined
  }
  const local = url?.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)
  if (!url || (url.protocol !== 'https:' && !local) || url.origin !== host.origin)
    throw new Error(
      `host.origin "${host.origin}" must be an https origin with no path, such as https://tools.example.com.`,
    )
  if (new TextEncoder().encode(host.signingKey ?? '').length < 32)
    throw new Error('host.signingKey must be at least 32 bytes.')
  if (typeof host.keyId !== 'string' || host.keyId.trim() === '')
    throw new Error('host.keyId must name the key.')
  if (host.provider === undefined) return
  const provider = providers.find((p) => p.oidc.id === host.provider)
  if (!provider)
    throw new Error(
      `host.provider is "${host.provider}", which is not one of the back-office identity providers the config declares.`,
    )
  // Story 372: an unlocked provider could be re-pointed at an issuer an administrator controls.
  if (!lockOf(provider, locked))
    throw new Error(
      `host.provider names ${provider.oidc.name}, which must be locked: set locked: true on it, so nobody can point it at another issuer.`,
    )
}
