/** Story 1119: what an undo gives back that no workspace holds, as it is published. */
import { mediaFiles, normaliseUuid } from '@crombolo/core'
import {
  appendCacheInstruction,
  ChangeSourceRepository,
  type Db,
  DomainRepository,
  type HostsBack,
  type KeptDomain,
  type KeptVersion,
  NodeRepository,
} from '@crombolo/data'

const NAMED = 3
/** Names in a sentence: the first three, and how many more. Pure. */
export const namesListed = (names: readonly string[]): string => {
  const said = names.slice(0, NAMED).map((name) => `"${name}"`)
  const more = names.length - said.length
  if (more > 0) return `${said.join(', ')} and ${more} more`
  return said.length < 2 ? (said[0] ?? '') : `${said.slice(0, -1).join(', ')} and ${said.at(-1)}`
}

/** What is said of hostnames that are not put back, by why. */
export const HOSTS_LEFT_SAID = {
  taken: (names: string) => `Hostnames another page has now, so not put back: ${names}.`,
  language: (names: string) => `Hostnames whose language is gone, so not put back: ${names}.`,
}

/** A sentence for each reason some of them can't be put back. Pure. */
export function hostsLeftSaid(cannot: ReadonlyMap<KeptDomain, 'taken' | 'language'>): string[] {
  return (['taken', 'language'] as const).flatMap((why) => {
    const names = [...cannot].flatMap(([{ name }, is]) => (is === why && name !== null ? name : []))
    return names.length > 0 ? [HOSTS_LEFT_SAID[why](namesListed(names))] : []
  })
}

/** Those of pages this publish made: one left out of it, or there already, has what it has. Pure. */
export const hostsDue = (hosts: readonly HostsBack[], made: ReadonlySet<string>): HostsBack[] =>
  hosts.filter(({ key }) => made.has(normaliseUuid(key)))

/** Gives them back in the publish's transaction, and answers what is said of those it can't. */
export async function hostsPutBack(
  tx: Db,
  workspaceId: number,
  made: readonly string[],
): Promise<string[]> {
  const { hosts } = await new ChangeSourceRepository(tx).givenBackBy(workspaceId)
  const due = hostsDue(hosts, new Set(made.map(normaliseUuid)))
  if (due.length === 0) return []
  const domains = new DomainRepository(tx)
  const says = hostsLeftSaid(await domains.cannotHave(due.flatMap(({ domains: own }) => own)))
  const nodes = new NodeRepository(tx)
  for (const { key, domains: own } of due) {
    const node = await nodes.byKey(key)
    if (node && !node.trashed) await domains.putBack(node.id, own)
  }
  await appendCacheInstruction(tx, { kind: 'content', payload: { domains: true } })
  return says
}

/** The earlier versions of what the undo a workspace is makes again, by key; none of any other. */
export async function versionsDue(
  tx: Db,
  workspaceId: number,
): Promise<ReadonlyMap<string, readonly KeptVersion[]>> {
  const { versions } = await new ChangeSourceRepository(tx).givenBackBy(workspaceId)
  return new Map(versions.map((one) => [normaliseUuid(one.key), one.versions]))
}

/** The files these versions had. Pure. */
export const filesOfVersions = (versions: readonly KeptVersion[]): string[] =>
  versions.flatMap(({ values = [] }) => mediaFiles(values).map(({ src }) => src))
