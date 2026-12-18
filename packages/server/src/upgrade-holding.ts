/**
 * Story 636: what `crombolo upgrade` does about servers still on an older release. Before a step
 * they cannot follow it announces it, and waits for each to say it now answers its holding page,
 * or to stop being seen; then names them and goes on. docs/packaging-and-upgrades.md, "A breaking
 * change on several servers".
 */
import {
  announceHolding,
  appendCacheInstruction,
  ContentEventRepository,
  compareVersions,
  type Db,
  endHolding,
  forgetHoldingAcks,
  type HoldingAck,
  liveNodes,
  type Migration,
  readHoldingAck,
} from '@crombolo/data'
import { VERSION } from './config.ts'

export const SITE_UPGRADED = 'Crombolo.SiteUpgraded'

/** Seen within this long, a server counts as running. */
const LIVE_WITHIN_MS = 60_000

export interface OlderServer {
  nodeId: string
  role: string | null
  /** Its release, or null for one from before releases were recorded. */
  release: string | null
  /** holding: it said so. gone: it stopped being seen. silent: it is seen but never answered. */
  state: 'holding' | 'gone' | 'silent' | 'running'
  held?: HoldingAck
}

export interface WaitOptions {
  /** How often a server polls: unseen for this and the margin, it has stopped. */
  pollMs: number
  marginMs?: number
  /** How long to wait for a server that is still seen but never answers. */
  timeoutMs?: number
  sleep?: (ms: number) => Promise<void>
  now?: () => number
}

/** The steps among those pending that an older release cannot follow: the contracts. Pure. */
export const breakingSteps = (pending: readonly Pick<Migration, 'name' | 'kind'>[]): string[] =>
  pending.filter((step) => step.kind === 'contract').map((step) => step.name)

/** The running servers on a release before this one. */
export async function olderServers(db: Db): Promise<OlderServer[]> {
  const live = await liveNodes(db, { seenWithinMs: LIVE_WITHIN_MS })
  return live
    .filter((node) => !node.cromboloVersion || compareVersions(node.cromboloVersion, VERSION) < 0)
    .map((node) => ({
      nodeId: node.nodeId,
      role: node.role,
      release: node.cromboloVersion,
      state: 'running' as const,
    }))
}

/**
 * Announces the breaking steps and waits until each older server has said it holds, or has
 * stopped being seen, or the time is up. Never refuses: what is left is named.
 */
export async function stepAsideFirst(
  db: Db,
  steps: readonly string[],
  by: string | null,
  options: WaitOptions,
): Promise<OlderServer[]> {
  const sleep = options.sleep ?? ((ms: number) => Bun.sleep(ms))
  const now = options.now ?? Date.now
  const goneAfter = options.pollMs + (options.marginMs ?? 30_000)
  const deadline = now() + (options.timeoutMs ?? goneAfter * 3)
  const servers = await olderServers(db)
  if (servers.length === 0) return []
  const at = new Date(now()).toISOString()
  await announceHolding(db, { release: VERSION, steps: [...steps], by, at })
  for (;;) {
    const seen = new Map(
      (await liveNodes(db, { seenWithinMs: LIVE_WITHIN_MS })).map((n) => [n.nodeId, n.lastSeen]),
    )
    for (const server of servers) {
      if (server.state !== 'running') continue
      const ack = await readHoldingAck(db, server.nodeId)
      if (ack && ack.at >= at) {
        server.state = 'holding'
        server.held = ack
        continue
      }
      const last = seen.get(server.nodeId)
      if (!last || now() - last.getTime() > goneAfter) server.state = 'gone'
    }
    if (servers.every((server) => server.state !== 'running')) return servers
    if (now() >= deadline) {
      for (const server of servers) if (server.state === 'running') server.state = 'silent'
      return servers
    }
    await sleep(Math.min(1_000, options.pollMs))
  }
}

/**
 * After the upgrade. With no breaking step run, the announcement is withdrawn and older servers
 * serve again. After one, it stays, naming this release, so every older server holds until it is
 * replaced (a framework contract need not move the site's schema, so nothing else tells them);
 * every server on this release is told to reload, and `Crombolo.SiteUpgraded` raised for a CDN.
 */
export async function afterUpgrade(
  db: Db,
  input: { servers: readonly OlderServer[]; steps: readonly string[]; ran: boolean },
): Promise<void> {
  const nodeIds = input.servers.map((server) => server.nodeId)
  if (!input.ran || input.steps.length === 0) return endHolding(db, nodeIds)
  await forgetHoldingAcks(db, nodeIds)
  await announceHolding(db, {
    release: VERSION,
    steps: [...input.steps],
    by: null,
    at: new Date().toISOString(),
  })
  await db.transaction(async (tx) => {
    await appendCacheInstruction(tx, { kind: 'schema', payload: { upgraded: VERSION } })
    await new ContentEventRepository(tx).record({
      kind: 'site-upgraded',
      entityType: 'Site',
      entityKey: null,
      facts: {
        v: 1,
        webhook: {
          alias: SITE_UPGRADED,
          key: VERSION,
          upgrade: { release: VERSION, steps: [...input.steps] },
        },
      },
      actor: { kind: 'system', name: 'upgrade', userKey: null },
    })
  })
}

/** How the upgrade describes an older server. Pure. */
export function describeOlderServer(server: OlderServer): string {
  const who = `${server.nodeId}${server.role ? ` (${server.role})` : ''} on ${server.release ?? 'an earlier release'}`
  switch (server.state) {
    case 'holding':
      return server.held?.fallback
        ? `${who} answers the built-in holding page until it is replaced: ${server.held.fallback}`
        : `${who} answers the holding page until it is replaced`
    case 'gone':
      return `${who} has stopped`
    case 'silent':
      return `${who} did not answer: restart it on this release`
    default:
      return `${who} is still running: it answers the holding page once a step it cannot follow runs`
  }
}
