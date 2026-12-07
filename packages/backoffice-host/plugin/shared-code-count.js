/**
 * Story 532: how many files Shared code holds, from the count each of its three trees' roots
 * gives: every file in every folder, folders left out. A tree that cannot be read counts none.
 */

/** The trees Shared code opens, by their address under the management API. */
export const SHARED_CODE_TREES = ['partial-view', 'stylesheet', 'script']

/**
 * @param {(url: string) => Promise<Response>} get
 * @param {string} api the management API's address, without a trailing slash
 */
export async function sharedCodeCount(get, api) {
  const counts = await Promise.all(
    SHARED_CODE_TREES.map(async (tree) => {
      try {
        const response = await get(`${api}/tree/${tree}/root?skip=0&take=0`)
        if (!response.ok) return 0
        const { count } = await response.json()
        return typeof count === 'number' ? count : 0
      } catch {
        return 0
      }
    }),
  )
  return counts.reduce((sum, count) => sum + count, 0)
}
