/** Site search's state in words (story 629). Pure, so the unit tests read it outside a browser. */

const count = (n) => n.toLocaleString('en-GB')
const pagesSay = (n) => `${count(n)} ${n === 1 ? 'page' : 'pages'}`

/**
 * @param {{ status: 'ready' | 'reloading' | 'setting-up' | 'down', pages: number | null, reload: { done: number, total: number } | null }} state
 * @returns {{ title: string, line: string, percent?: number, reloadable: boolean }}
 */
export function siteSearchSays({ status, pages, reload }) {
  const progress = reload && `${count(reload.done)} of ${pagesSay(reload.total)}`
  const percent = reload ? Math.floor((reload.done / Math.max(1, reload.total)) * 100) : undefined
  if (status === 'down')
    return {
      title: 'Not responding',
      line: progress ? `Paused at ${progress}` : 'Visitors can’t search',
      percent,
      reloadable: false,
    }
  if (status === 'setting-up')
    return {
      title: 'Setting up',
      line: progress ?? 'Visitors can’t search yet',
      percent,
      reloadable: false,
    }
  if (reload) return { title: 'Reloading', line: progress, percent, reloadable: false }
  return { title: 'Ready', line: `${pagesSay(pages ?? 0)} can be found`, reloadable: true }
}

/** How long until the state is asked for again: often while a reload runs, seldom otherwise. */
export const askAgainIn = (state) =>
  ['reloading', 'setting-up'].includes(state?.status) ? 1_500 : 15_000
