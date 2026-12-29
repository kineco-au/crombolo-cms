/**
 * Story 636: what `crombolo upgrade` does about servers still on an older release. Before a step
 * they cannot follow it announces it, and waits for each to say it now answers its holding page,
 * or to stop being seen; then names them and goes on. docs/packaging-and-upgrades.md, "A breaking
 * change on several servers".
 */
import {
  announceHolding,
  appendCacheInstruction,
  beatHolding,
  ContentEventRepository,
  compareVersions,
  type Db,
  dropHolding,
  endHolding,
  forgetHoldingAcks,
  type HoldingAck,
  type HoldingAnnouncement,
  holdingStands,
  type LiveNode,
  latestLedgerId,
  liveNodes,
  type Migration,
  readHoldingAck,
  readHoldingAnnouncement,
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
  /** Stops it, as Ctrl-C does. */
  signal?: AbortSignal
  sleep?: (ms: number) => Promise<void>
  now?: () => number
}

/** The steps among those pending that an older release cannot follow: the contracts. Pure. */
export const breakingSteps = (pending: readonly Pick<Migration, 'name' | 'kind'>[]): string[] =>
  pending.filter((step) => step.kind === 'contract').map((step) => step.name)

/** From 0.117.0 a server goes on being seen while it makes its holding page. */
const quietAsItCollects = ({ release }: OlderServer) =>
  !release || compareVersions(release, '0.117.0') < 0

/** How often an upgrade says that it is still there. */
const BEAT_MS = 10_000

/** One whose clock is this far behind is still looked for. */
const CLOCKS_APART_MS = 60 * 60_000

const isOlder = ({ cromboloVersion }: LiveNode) =>
  !cromboloVersion || compareVersions(cromboloVersion, VERSION) < 0

/** The running servers on a release before this one. */
export async function olderServers(db: Db): Promise<OlderServer[]> {
  return (await liveNodes(db, { seenWithinMs: LIVE_WITHIN_MS })).filter(isOlder).map(asOlder)
}

const asOlder = (node: LiveNode): OlderServer => ({
  nodeId: node.nodeId,
  role: node.role,
  release: node.cromboloVersion,
  state: 'running',
})

/** An upgrade stopped by whoever ran it, with nothing changed. */
export class UpgradeStoppedError extends Error {
  constructor() {
    super('Stopped before anything was changed. The servers serve the site again.')
  }
}

/**
 * Announces the breaking steps and waits until each older server has said it holds, or has
 * stopped being seen, or the time is up. Never refuses: what is left is named. Whether one is
 * running is whether its row moves on, so no clock is compared with another. Stopped by `signal`,
 * it withdraws the announcement and throws.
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
  const began = now()
  const deadline = began + (options.timeoutMs ?? goneAfter * 3)
  const recent = new Set((await olderServers(db)).map(({ nodeId }) => nodeId))
  const candidates = async () =>
    (await liveNodes(db, { seenWithinMs: CLOCKS_APART_MS })).filter(isOlder)
  const watched = new Map(
    (await candidates()).map((node) => [
      node.nodeId,
      { server: asOlder(node), seen: node.lastSeen.getTime(), at: began, moved: false },
    ]),
  )
  if (watched.size === 0) return []
  const before = await readHoldingAnnouncement(db)
  const standing = before && (await holdingStands(db, before)) ? before : (before?.before ?? null)
  // With nobody holding, an answer there is one to an earlier upgrade.
  if (!before) await forgetHoldingAcks(db, [...watched.keys()])
  const id = crypto.randomUUID()
  await announceHolding(db, {
    release: VERSION,
    steps: [...steps],
    by,
    at: new Date(now()).toISOString(),
    id,
    beat: 0,
    beatAt: new Date().toISOString(),
    ledger: await latestLedgerId(db),
    ...(standing ? { before: standing } : {}),
  })
  const stopped = async () => {
    await dropHolding(db, id)
    throw new UpgradeStoppedError()
  }
  /** Of a server on a release before story 966 the answer names no upgrade, but says its release. */
  const answers = (ack: HoldingAck | undefined, server: OlderServer) =>
    ack !== undefined && (ack.to === undefined ? ack.release === server.release : ack.to === id)
  for (;;) {
    if (options.signal?.aborted) await stopped()
    for (const node of await candidates()) {
      const one = watched.get(node.nodeId)
      if (one && node.lastSeen.getTime() !== one.seen)
        Object.assign(one, { seen: node.lastSeen.getTime(), at: now(), moved: true })
    }
    for (const [nodeId, { server, at, moved }] of watched) {
      if (server.state !== 'running') continue
      const ack = await readHoldingAck(db, nodeId)
      if (answers(ack, server)) {
        server.state = 'holding'
        server.held = ack
        continue
      }
      // Of a release before story 966, one gone quiet since it was told may be making its page.
      const quiet = now() - at
      if (!moved && !recent.has(nodeId)) {
        if (quiet > options.pollMs * 2 + 2_000) watched.delete(nodeId)
      } else if (quiet > goneAfter && !(moved && quietAsItCollects(server) && now() < deadline))
        server.state = 'gone'
    }
    const servers = () => [...watched.values()].map(({ server }) => server)
    if (servers().every((server) => server.state !== 'running')) return servers()
    if (now() >= deadline) {
      for (const [nodeId, { server, moved }] of watched)
        if (!moved && !recent.has(nodeId)) watched.delete(nodeId)
        else if (server.state === 'running') server.state = 'silent'
      return servers()
    }
    await sleep(Math.min(1_000, options.pollMs))
  }
}

/** Says every few seconds that the upgrade is still there, until told to stop. */
export function keepAnnounced(db: Db): () => void {
  const timer = setInterval(() => {
    void readHoldingAnnouncement(db)
      .then((now) => (now?.id && !now.done ? beatHolding(db, now.id) : undefined))
      .catch(() => {})
  }, BEAT_MS)
  timer.unref()
  return () => clearInterval(timer)
}

/**
 * After the upgrade, however it ended. With no breaking step in, by this run or one before it
 * that wasn't finished, the announcement is withdrawn and older servers serve again. After one,
 * it stays, naming this release, so every older server holds until it is replaced (a framework
 * contract need not move the site's schema, so nothing else tells them). Once `finished`, every
 * server on this release is told to reload, and `Crombolo.SiteUpgraded` raised for a CDN.
 */
export async function afterUpgrade(
  db: Db,
  /** `ledger`: the newest ledger row as this run began. */
  input: { finished: boolean; steps: readonly string[]; ledger: number },
): Promise<void> {
  const found = await readHoldingAnnouncement(db)
  if (found && compareVersions(VERSION, found.release) < 0) return
  const settled = found && (found.done || (found.id === undefined && found.by === null))
  const mine: HoldingAnnouncement = {
    release: VERSION,
    steps: [...input.steps],
    by: null,
    at: new Date().toISOString(),
    id: crypto.randomUUID(),
    ledger: input.ledger,
  }
  // With no server to wait for nothing was announced, though one may start yet.
  const announced = !found || settled ? mine : found
  if (!(await holdingStands(db, announced))) {
    if (!found || settled) return
    if (found.id) await dropHolding(db, found.id)
    else await endHolding(db, [])
    return
  }
  const steps = [
    ...new Set([
      ...(announced.before?.done ? [] : (announced.before?.steps ?? [])),
      ...announced.steps,
    ]),
  ]
  await announceHolding(db, {
    release: VERSION,
    steps,
    by: null,
    at: new Date().toISOString(),
    id: announced.id ?? crypto.randomUUID(),
    ledger: announced.ledger ?? input.ledger,
    broken: true,
    ...(input.finished ? { done: true } : {}),
  })
  if (!input.finished) return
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
          upgrade: { release: VERSION, steps },
        },
      },
      actor: { kind: 'system', name: 'upgrade', userKey: null },
    })
  })
}

/** Without a word for this long, by this clock, an upgrade is said not to be running. */
const SILENT_AFTER_MS = 60_000

/** What the announcement there is says to whoever looks after the site; nothing once it is finished. */
export async function upgradeStanding(
  db: Db,
  now = new Date(),
): Promise<{ stopped: boolean; says: string } | undefined> {
  const announced = await readHoldingAnnouncement(db)
  if (!announced || announced.done) return undefined
  if (announced.id === undefined && announced.by === null) return undefined
  const { release } = announced
  const since = now.getTime() - Date.parse(announced.beatAt ?? announced.at)
  // One from a release before story 966 says when it began, and no more.
  const running = announced.beatAt
    ? since < SILENT_AFTER_MS
    : !announced.broken && since < 10 * 60_000
  if (running)
    return {
      stopped: false,
      says: `An upgrade to ${release} is under way. Servers on an earlier release answer the holding page.`,
    }
  return (await holdingStands(db, announced))
    ? {
        stopped: true,
        says: `An upgrade to ${release} stopped part-way: run \`crombolo upgrade\` again to finish it. Servers on an earlier release answer the holding page.`,
      }
    : {
        stopped: true,
        says: `An upgrade to ${release} stopped before it changed anything, and servers may still answer the holding page. Run \`crombolo upgrade\` again, or wait: those on 0.117.0 or later serve the site again within four minutes.`,
      }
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
