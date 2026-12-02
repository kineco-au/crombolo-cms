/**
 * Story 491: which addresses a remote may send the command line to. A link to a media
 * file follows the remote: a public remote gives only `https` links to public addresses,
 * a remote on the person's own network may give local ones, and nothing is ever fetched
 * from a link-local address, where cloud metadata lives.
 */
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

export type AddressKind = 'loopback' | 'private' | 'link-local' | 'public'

function v4Kind(parts: readonly number[]): AddressKind {
  const [a = 0, b = 0] = parts
  if (a === 127 || a === 0) return 'loopback'
  if (a === 169 && b === 254) return 'link-local'
  if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return 'private'
  // Carrier-grade NAT, which a cloud's internal services also use.
  if (a === 100 && b >= 64 && b <= 127) return 'private'
  return 'public'
}

/** The 16-bit groups of an IPv6 address, or undefined when it is not one. */
function v6Groups(text: string): number[] | undefined {
  let address = text
  const dotted = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(address)
  if (dotted) {
    const [a = 0, b = 0, c = 0, d = 0] = (dotted[2] as string).split('.').map(Number)
    address = `${dotted[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`
  }
  const halves = address.split('::')
  if (halves.length > 2) return undefined
  const head = halves[0] ? halves[0].split(':') : []
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const missing = 8 - head.length - tail.length
  if (halves.length === 1 ? missing !== 0 : missing < 0) return undefined
  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...tail]
  return groups.map((g) => Number.parseInt(g, 16))
}

/** What kind of address an IP is; a name that is not an IP is undefined. */
export function addressKind(ip: string): AddressKind | undefined {
  const text = ip.replace(/^\[|\]$/g, '').replace(/%.*$/, '')
  if (isIP(text) === 4) return v4Kind(text.split('.').map(Number))
  if (isIP(text) !== 6) return undefined
  const g = v6Groups(text)
  if (g?.length !== 8 || g.some(Number.isNaN)) return 'link-local'
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = g
  const embedded = [g6 >> 8, g6 & 0xff, g7 >> 8, g7 & 0xff]
  // IPv4-mapped, IPv4-compatible and the NAT64 prefix carry an IPv4 address.
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0) {
    if (g5 === 0xffff) return v4Kind(embedded)
    if (g5 === 0 && g6 === 0 && g7 === 1) return 'loopback'
    if (g5 === 0 && g6 === 0 && g7 === 0) return 'loopback'
    if (g5 === 0) return v4Kind(embedded)
  }
  if (g0 === 0x64 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0)
    return v4Kind(embedded)
  if ((g0 & 0xffc0) === 0xfe80) return 'link-local'
  if ((g0 & 0xfe00) === 0xfc00) return 'private'
  return 'public'
}

/** Every address a host stands for: itself when it is an IP, else what its name gives. */
export type Resolve = (host: string) => Promise<readonly string[]>

export const resolveHost: Resolve = async (host) => {
  const bare = host.replace(/^\[|\]$/g, '')
  if (isIP(bare) !== 0) return [bare]
  if (bare === 'localhost' || bare.endsWith('.localhost')) return ['127.0.0.1']
  return (await lookup(bare, { all: true })).map((found) => found.address)
}

const RANK: Record<AddressKind, number> = { public: 0, private: 1, loopback: 1, 'link-local': 2 }

/** The least public kind among a host's addresses; `link-local` when it has none. */
async function hostKind(host: string, resolve: Resolve): Promise<AddressKind> {
  let addresses: readonly string[]
  try {
    addresses = await resolve(host)
  } catch {
    return 'link-local'
  }
  if (addresses.length === 0) return 'link-local'
  let worst: AddressKind = 'public'
  for (const address of addresses) {
    const kind = addressKind(address) ?? 'link-local'
    if (RANK[kind] > RANK[worst]) worst = kind
  }
  return worst
}

/**
 * Why a media link a remote gave may not be fetched, or undefined when it may. `remote` is
 * the remote's own address. A link on the remote's origin is the remote's to give.
 */
export async function mediaLinkProblem(
  link: string,
  remote: string,
  resolve: Resolve = resolveHost,
): Promise<string | undefined> {
  let url: URL
  try {
    url = new URL(link)
  } catch {
    return 'it is not an address'
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return `${url.protocol} is not fetched`
  if (url.username || url.password) return 'it carries a sign-in of its own'
  const home = new URL(remote)
  if (url.origin === home.origin) return undefined
  const kind = await hostKind(url.hostname, resolve)
  if (kind === 'link-local') return `${url.hostname} is not an address media is fetched from`
  if (kind === 'public')
    return url.protocol === 'https:' ? undefined : `${url.hostname} is not asked without https`
  // A loopback or private address: only a remote on the person's own network may name one.
  const homeKind = await hostKind(home.hostname, resolve)
  return homeKind === 'public'
    ? `${url.hostname} is on a private network, and ${home.hostname} is not`
    : undefined
}

/** Whether an address is under an API's own address: its origin, and its path or below. */
export function isUnder(link: string, api: string): boolean {
  let url: URL
  let base: URL
  try {
    url = new URL(link)
    base = new URL(api)
  } catch {
    return false
  }
  if (url.origin !== base.origin || url.username || url.password) return false
  const path = base.pathname.replace(/\/$/, '')
  return url.pathname === path || url.pathname.startsWith(`${path}/`)
}

/** An address as it may be opened: on the remote's own origin, written out again; else undefined. */
export function openable(link: string, remote: string): string | undefined {
  try {
    const url = new URL(link)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined
    if (url.username || url.password) return undefined
    return url.origin === new URL(remote).origin ? url.href : undefined
  } catch {
    return undefined
  }
}
