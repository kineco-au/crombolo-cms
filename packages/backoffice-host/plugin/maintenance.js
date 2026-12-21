/**
 * Editing paused for maintenance (story 409): every few seconds the back office asks
 * whether editing is paused, and shows a banner saying why and when saving is back, for
 * everyone signed in. It goes by itself when the pause's time passes, without a reload.
 * Administrators also see there that the site is close to its memory limit or short of it
 * (story 699).
 */
import { bannerLines, msUntilBack } from './maintenance-words.js'

const base = () =>
  (document.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(/\/$/, '')

export const MAINTENANCE_ENDPOINT = () => `${base()}/crombolo/api/maintenance`

/** How often the back office asks. */
export const POLL_MS = 5000

/** What the banner has to say: `{ paused, memory }`; undefined when it could not be asked. */
export async function readNotice(fetcher = fetch) {
  const response = await fetcher(MAINTENANCE_ENDPOINT(), {
    credentials: 'include',
    headers: { accept: 'application/json' },
  }).catch(() => undefined)
  if (!response?.ok) return undefined
  const body = await response.json().catch(() => undefined)
  return body ? { paused: body.paused ?? null, memory: body.memory } : undefined
}

let banner
let room
let ends

/** Shows what `notice` says, or takes the banner away for nothing; the back office moves to make room. */
export async function showNotice(notice) {
  clearTimeout(ends)
  const lines = bannerLines(notice).length
  if (lines === 0) {
    banner?.remove()
    room?.remove()
    banner = undefined
    room = undefined
    return
  }
  const { BANNER_HEIGHT } = await import('./maintenance-banner.js')
  if (!banner) {
    banner = document.createElement('crombolo-maintenance-banner')
    document.body.prepend(banner)
  }
  banner.notice = notice
  // Below the view-as banner when that shows too.
  const above = document.querySelector('crombolo-view-as-banner') ? 40 : 0
  banner.style.setProperty('--crombolo-maintenance-top', `${above}px`)
  if (!room) {
    room = document.createElement('style')
    room.id = 'crombolo-maintenance-room'
    document.head.append(room)
  }
  room.textContent = `umb-app { display: block; position: fixed; inset: ${above + lines * BANNER_HEIGHT}px 0 0 0; }`
  const left = notice.paused ? msUntilBack(notice.paused) : null
  if (left !== null)
    ends = setTimeout(() => void showNotice({ ...notice, paused: null }), left + 250)
}

export const onInit = async () => {
  const check = async () => {
    const notice = await readNotice()
    if (notice === undefined) return
    if (JSON.stringify(banner?.notice ?? { paused: null }) !== JSON.stringify(notice))
      await showNotice(notice)
  }
  await check()
  setInterval(() => void check(), POLL_MS)
}
