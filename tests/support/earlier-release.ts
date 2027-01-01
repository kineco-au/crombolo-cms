/**
 * What only a release before 0.118.0 could leave in a site: a draft in Main, a Library folder in
 * the recycle bin with its items. It ends with the support of upgrades from before 0.118.0.
 */
import { type Harness, resumed, V1, writesDirectly } from './harness.ts'
import { secondServer } from './second-server.ts'

/**
 * Runs `make` with a client of a server that writes to Main as those releases did, and closes it.
 * What a test then asks is asked of `h`, on the same database.
 */
export async function leftByAnEarlierRelease<T>(
  h: Harness,
  make: (earlier: Harness) => Promise<T>,
): Promise<T> {
  const server = await secondServer(h.server, { nodeId: 'earlier' }, { mainWritten: () => true })
  writesDirectly(server)
  try {
    return await make(resumed(server, h.cookie()))
  } finally {
    await server.close()
    await h.server.poll()
  }
}

/** The same, where what `make` calls asks `h` itself: all it asks meanwhile goes to that server. */
export const asAnEarlierRelease = <T>(h: Harness, make: () => Promise<T>): Promise<T> =>
  leftByAnEarlierRelease(h, async (earlier) => {
    const own = { ...h }
    Object.assign(h, earlier, { server: h.server })
    try {
      return await make()
    } finally {
      Object.assign(h, own)
    }
  })

/** Moves a Library folder to the recycle bin with the items in it, which Main refuses now. */
export const folderBinnedWithItems = (h: Harness, key: string): Promise<void> =>
  leftByAnEarlierRelease(h, async (earlier) => {
    const gone = await earlier.put(`${V1}/element/folder/${key}/move-to-recycle-bin`, {})
    if (!gone.ok) throw new Error(`The folder ${key} was not deleted: ${await gone.text()}`)
  })
