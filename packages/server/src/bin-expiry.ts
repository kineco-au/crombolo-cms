/** What has been in the recycle bin for its days goes by itself (story 1152). docs/changes.md. */
import {
  type DocumentOperations,
  type ElementOperations,
  type MediaOperations,
  RECYCLE_BIN_KEY,
  type Refusal,
  systemActor,
} from '@crombolo/content'
import { ObjectTypes, reached } from '@crombolo/core'
import {
  assertNodeMayWrite,
  binExpiresFrom,
  binExpiryBegins,
  binExpiryEnds,
  ChangeRepository,
  changeThatBinned,
  type Db,
  goesFromBin,
  leaveBinTurn,
  NodeRepository,
  type NodeSchemaState,
  type TopInBin,
  takeBinTurn,
  topsInBin,
  WorkspaceRepository,
  WriteRejectedError,
} from '@crombolo/data'
import { announceChangeClosed, keepRemoved, keepRemovedFolder } from './content-events.ts'
import { logger } from './logging.ts'
import type { WebhookService } from './webhooks.ts'

/** Nobody else begins within this, though the server at it has stopped. */
const TURN_MS = 10 * 60_000

export interface BinExpiryOptions {
  db: Db
  /** 0 where nothing goes by itself. */
  days: number
  nodeId: string
  nodeState: NodeSchemaState
  documents: Pick<DocumentOperations, 'deleteFromBin'>
  media: Pick<MediaOperations, 'deleteFromBin'>
  elements: Pick<ElementOperations, 'remove'>
  webhooks: Pick<WebhookService, 'factsFor'>
  /** Called once something waits in the outbox. */
  nudge?(): void
}

/** By key: what went, and what is due and stays for now. */
export interface BinExpired {
  deleted: string[]
  passed: string[]
}

export interface BinExpiry {
  /** Notes since when the days are counted, or that nothing goes by itself. */
  begin(now?: Date): Promise<Date | undefined>
  run(now?: Date, stopped?: () => boolean): Promise<BinExpired>
}

/** Thrown inside a deletion: what is due no longer is, or something keeps it. */
class Stays extends Error {
  constructor(readonly why?: string) {
    super(why ?? 'It is no longer due.')
  }
}

const KIND = new Map<string, 'document' | 'media' | 'element' | 'folder'>([
  [ObjectTypes.Document, 'document'],
  [ObjectTypes.Media, 'media'],
  [ObjectTypes.Element, 'element'],
  [ObjectTypes.ElementContainer, 'folder'],
])

/** What the audit log and the change that keeps an item say. Pure. */
export const expiredSays = (days: number): string =>
  `Removed from the recycle bin after ${days} ${days === 1 ? 'day' : 'days'}`

/** When what is in the bin goes, as its list says it; null where nothing goes by itself. */
export async function goesAtOf(
  db: Db,
  days: number,
): Promise<(trashedAt: Date | undefined) => string | null> {
  const from = days > 0 ? await binExpiresFrom(db) : undefined
  return (trashedAt) => (from ? goesFromBin(trashedAt, from, days).toISOString() : null)
}

export function createBinExpiry(options: BinExpiryOptions): BinExpiry {
  const { db, days, nodeId } = options
  const actor = systemActor('The recycle bin', { note: expiredSays(days) })
  /** Why each that stays was last said to. */
  const said = new Map<string, string>()

  const mayWrite = () =>
    assertNodeMayWrite(db, options.nodeState).then(
      () => true,
      (error: unknown) => {
        if (error instanceof WriteRejectedError) return false
        throw error
      },
    )

  async function begin(now = new Date()): Promise<Date | undefined> {
    if (!(await mayWrite())) return undefined
    if (days > 0) return binExpiryBegins(db, now)
    await binExpiryEnds(db)
    return undefined
  }

  /** Asked again under the lock; what is in no change is kept in the run's own. */
  const stillDue = (from: Date, now: Date) => async (tx: Db, key: string) => {
    const [top] = await topsInBin(tx, key)
    if (!top || goesFromBin(top.trashedAt, from, days) > now) throw new Stays()
    const workspaces = new WorkspaceRepository(tx)
    if ((await workspaces.movingOutOfBin(top.id)).length > 0)
      throw new Stays('a change that is open restores it')
    const nodes = new NodeRepository(tx)
    const node = await nodes.byId(top.id)
    if (node && (await workspaces.worksOn(node)))
      throw new Stays('a workspace that is open has edited it, or something below it')
    if (!node || (await changeThatBinned(tx, nodes, node))) return
    const kind = KIND.get(top.objectType)
    if (kind === 'folder') await keepRemovedFolder(tx, RECYCLE_BIN_KEY, node)
    else if (kind) await keepRemoved(tx, kind, RECYCLE_BIN_KEY, [node])
    await new ChangeRepository(tx).nameOpen(RECYCLE_BIN_KEY, expiredSays(days))
  }

  async function goes(
    { key, objectType }: TopInBin,
    first: (tx: Db, key: string) => Promise<void>,
  ): Promise<{ ok: true } | Refusal> {
    switch (KIND.get(objectType)) {
      case 'document':
        return options.documents.deleteFromBin(actor, [key], { first })
      case 'media': {
        const done = await options.media.deleteFromBin(actor, [key], { first, each: true })
        if (done.ok && done.deleted.length === 0) throw new Stays()
        return done
      }
      default:
        return options.elements.remove(actor, key, { first })
    }
  }

  function stays(key: string, name: string | null, why: string) {
    if (said.get(key) === why) return
    said.set(key, why)
    logger('jobs').warning(
      '"{name}" stays in the recycle bin past its {days} days, and is tried again every hour: {why}',
      { name: name ?? key, days, why },
    )
  }

  /** The change that kept what was in no other, finished once the run is. */
  const finish = async () => {
    const closed = await db.transaction(async (tx) => {
      const changes = new ChangeRepository(tx)
      const one = await changes.closeOpen(RECYCLE_BIN_KEY)
      if (one) await announceChangeClosed(tx, { ...one, kind: 'delete' }, options.webhooks, actor)
      return one
    })
    if (closed) options.nudge?.()
  }

  async function run(now = new Date(), stopped = () => false): Promise<BinExpired> {
    const out: BinExpired = { deleted: [], passed: [] }
    const from = await begin(now)
    if (!from || goesFromBin(undefined, from, days) > now) return out
    const turn = () => takeBinTurn(db, nodeId, TURN_MS)
    if (!(await turn())) return out
    try {
      const due = (await topsInBin(db))
        .map((top) => ({ top, at: goesFromBin(top.trashedAt, from, days).getTime() }))
        .filter(({ at }) => at <= now.getTime())
        .sort((a, b) => (a.top.trashedAt?.getTime() ?? 0) - (b.top.trashedAt?.getTime() ?? 0))
      const first = stillDue(from, now)
      for (const { top } of due) {
        if (stopped() || !(await mayWrite()) || !(await turn())) return out
        await reached('recycle-bin:due')
        try {
          const done = await goes(top, first)
          if (done.ok) {
            out.deleted.push(top.key)
            said.delete(top.key)
            continue
          }
          stays(top.key, top.name, done.reason)
        } catch (error) {
          if (error instanceof Stays && !error.why) continue
          stays(top.key, top.name, error instanceof Error ? error.message : String(error))
        }
        out.passed.push(top.key)
      }
      await finish()
      return out
    } finally {
      await leaveBinTurn(db, nodeId)
    }
  }

  return { begin, run }
}
