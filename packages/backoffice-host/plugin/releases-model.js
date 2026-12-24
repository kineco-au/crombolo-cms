/** Releases (story 790): their addresses, and what is said of one and of each workspace in it. Pure, but for showing one. */

export const RELEASES_PATH = 'section/releases'

export function showRelease(key) {
  const to = new URL(RELEASES_PATH, document.baseURI)
  if (key) to.searchParams.set('release', key)
  history.pushState(null, '', `${to.pathname}${to.search}`)
}
