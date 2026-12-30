/**
 * The servers a deployment's types leave waiting for a restart (story 1109).
 * docs/schema-as-code.md, "Raised by a server".
 */
import { type Db, type LiveNode, liveNodes, whyBehind } from '@crombolo/data'

/** Longer than a server's poll, at which it says where it is. */
const REPORTS_WITHIN_MS = 7_000
const SEEN_WITHIN_MS = 60_000

/** Whether only a restart brings this server to the types its database has. */
export const needsRestart = async (db: Db, node: LiveNode): Promise<boolean> =>
  node.version !== null &&
  (await whyBehind(
    db,
    { version: node.version, revision: node.revision ?? '' },
    node.cromboloVersion ?? '0',
  )) === 'restart'

/**
 * Those running that have to be restarted, once each has had the time to say where it is now: one
 * in development reads the files by itself. With none seen, or none behind, it waits for nothing.
 */
export async function serversToRestart(
  db: Db,
  { waitMs = REPORTS_WITHIN_MS }: { waitMs?: number } = {},
): Promise<Array<{ nodeId: string; role: string | null }>> {
  const before = await liveNodes(db, { seenWithinMs: SEEN_WITHIN_MS })
  const until = Date.now() + waitMs
  let now = before
  for (;;) {
    const behind: LiveNode[] = []
    for (const node of now) if (await needsRestart(db, node)) behind.push(node)
    if (behind.length === 0) return []
    if (Date.now() >= until)
      return behind
        .filter((node) => {
          const was = before.find(({ nodeId }) => nodeId === node.nodeId)
          return !was || node.lastSeen > was.lastSeen
        })
        .map(({ nodeId, role }) => ({ nodeId, role }))
    await Bun.sleep(250)
    now = await liveNodes(db, { seenWithinMs: SEEN_WITHIN_MS })
  }
}
