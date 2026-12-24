/**
 * A server that dies as it publishes a workspace (story 788), run as a process of its own:
 * `<site root> <sqlite file> before|after hand|timer <workspace> <now>`. Before the commit is with
 * its files written and every row in the transaction; after is as soon as it has committed.
 * `releases/<key>` in place of the workspace is a release (story 790), with how many it holds last.
 */
import { WorkspaceRepository } from '@crombolo/data'
import { ADMIN, BACKOFFICE, signedInServer } from './harness.ts'
import { siteOptions } from './waiting-options.ts'

const [root, sqliteFile, when, how, workspace, now, held] = process.argv.slice(2) as string[]
const die = () => {
  process.kill(process.pid, 'SIGKILL')
}

const h = await signedInServer({
  keepDatabase: true,
  ...siteOptions(root as string, [], sqliteFile),
})
const { closeMerged } = WorkspaceRepository.prototype
let closing = false
// The timer tries all of it out before it publishes, and that closes it too.
let trials = how === 'timer' ? Number(held ?? 1) : 0
WorkspaceRepository.prototype.closeMerged = async function (...args) {
  await closeMerged.apply(this, args)
  if (trials-- > 0) return
  if (when === 'before') die()
  closing = true
}
// The outermost lock is let go once all of it has committed, on either database.
const { locks } = h.server.db
const withLock = locks.withLock.bind(locks)
let deep = 0
locks.withLock = async (id, fn) => {
  deep++
  try {
    return await withLock(id, fn)
  } finally {
    deep--
    if (closing && deep === 0) die()
  }
}
if (how === 'timer') await h.server.runScheduledWorkspaces(new Date(now as string))
else
  await h.call(
    `${BACKOFFICE}/crombolo/api/${workspace?.includes('/') ? workspace : `workspaces/${workspace}`}/publish`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    },
  )
console.log(`Still running, signed in as ${ADMIN.username}.`)
process.exit(0)
