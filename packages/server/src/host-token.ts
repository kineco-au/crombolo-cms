/**
 * A host token (story 178): the back office's signed statement, for a service
 * the host runs elsewhere, of who is signed in. Short-lived, addressed to the
 * one host origin configured, and signed with a key the host holds.
 * docs/bundles.md, "Tools a host provides".
 */
import type { Principal } from '@crombolo/api-management/domain'
import { SignJWT } from 'jose'
import type { HostConfig } from './host-config.ts'

export { checkHost, type HostConfig } from './host-config.ts'

/** How long a token lasts, in seconds. */
export const HOST_TOKEN_SECONDS = 300

/** How long a token issued to the site's own code is handed out again: until a minute before it expires. */
export const HOST_TOKEN_REUSE_SECONDS = HOST_TOKEN_SECONDS - 60

/** Who the token is about, and which site says so. */
export interface HostTokenSubject {
  user: { key: string; name: string }
  groups: readonly string[]
  sections: readonly string[]
  site: { name: string; nodeId: string; url?: string }
  /** Who the person is at the host's provider (story 372), when their link recorded it. */
  host?: { sub: string; iss: string }
}

export async function issueHostToken(
  host: HostConfig,
  subject: HostTokenSubject,
  now = new Date(),
): Promise<string> {
  const issuedAt = Math.floor(now.getTime() / 1000)
  const token = new SignJWT({
    name: subject.user.name,
    groups: [...subject.groups],
    sections: [...subject.sections],
    site: { name: subject.site.name, nodeId: subject.site.nodeId },
    ...(subject.host ? { host_sub: subject.host.sub, host_iss: subject.host.iss } : {}),
  })
    .setProtectedHeader({ alg: 'HS256', kid: host.keyId, typ: 'JWT' })
    .setSubject(subject.user.key)
    .setAudience(host.origin)
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + HOST_TOKEN_SECONDS)
  if (subject.site.url) token.setIssuer(subject.site.url)
  return token.sign(new TextEncoder().encode(host.signingKey))
}

/**
 * Story 554: host tokens for the site's own live-site handlers. Each person's last token is
 * answered again while fresh and while what they hold is unchanged, so only a new issue counts
 * against their rate. Undefined for a principal that is not a person, or when `issue` refuses.
 */
export function reusedHostTokens(
  issue: (principal: Principal) => Promise<string | undefined>,
  now: () => number = Date.now,
): (principal: Principal) => Promise<string | undefined> {
  const last = new Map<
    string,
    { holds: string; token: Promise<string | undefined>; until: number }
  >()
  return (principal) => {
    if (principal.ci || principal.viaClient) return Promise.resolve(undefined)
    const at = now()
    for (const [key, entry] of last) if (entry.until <= at) last.delete(key)
    const holds = JSON.stringify([
      principal.name,
      // Sorted: the database answers a person's groups in no set order.
      principal.groups.map((group) => group.alias).sort(),
      [...principal.allowedSections].sort(),
    ])
    const held = last.get(principal.id)
    if (held && held.holds === holds) return held.token
    const token = Promise.resolve()
      .then(() => issue(principal))
      .catch(() => undefined)
    const entry = { holds, token, until: at + HOST_TOKEN_REUSE_SECONDS * 1000 }
    last.set(principal.id, entry)
    void token.then((issued) => {
      if (!issued && last.get(principal.id) === entry) last.delete(principal.id)
    })
    return token
  }
}
