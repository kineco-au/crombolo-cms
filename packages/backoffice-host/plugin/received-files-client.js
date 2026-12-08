/**
 * Received files on the live side (story 548): read through this site
 * (`<backoffice>/crombolo/api/live/received…`), and a copy added to this site's media. The copy
 * goes where an upload by the person goes on this side, so its call, and the folders offered,
 * carry this side's workspace for the tab even though the page is on the live side.
 */
import { liveAddress, problemOf, readLive } from './live-reads.js'
import { foldersOf, moreFolders } from './received-files-model.js'
import { workspaceHeaders } from './workspace-client.js'

const backOffice = () =>
  (document.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(/\/$/, '')

/** A page of the list, newest first. */
export const listReceived = (query) => readLive('received', query)

/** The file's address through this site, for a download or a preview. */
export const receivedFileUrl = (id) => liveAddress(`received/${encodeURIComponent(id)}/file`)

/**
 * Makes a copy as a media item on this site, in `folder` (a key, or null for the top).
 * Answers `{ key, name, folder, link }`; throws with the reason in words.
 */
export async function addToLibrary(id, folder) {
  const response = await fetch(liveAddress(`received/${encodeURIComponent(id)}/library`), {
    method: 'POST',
    credentials: 'include',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      ...workspaceHeaders(undefined, 'here'),
    },
    body: JSON.stringify({ folder }),
  }).catch(() => undefined)
  if (!response) throw problemOf(503, null)
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.title ?? 'This couldn’t be added')
  return body
}

const TAKE = 100

/** The folders in a folder of this side's media (`parent` null for the top), as this tab sees them. */
export async function mediaFolders(parent) {
  const folders = []
  for (let skip = 0; skip < TAKE * 20; skip += TAKE) {
    const path = parent
      ? `tree/media/children?parentId=${encodeURIComponent(parent)}&skip=${skip}&take=${TAKE}`
      : `tree/media/root?skip=${skip}&take=${TAKE}`
    const response = await fetch(`${backOffice()}/management/api/v1/${path}`, {
      credentials: 'include',
      headers: { accept: 'application/json', ...workspaceHeaders(undefined, 'here') },
    })
    if (!response.ok) throw new Error('The folders couldn’t be read')
    const page = await response.json()
    folders.push(...foldersOf(page.items))
    if (!moreFolders(page.items, page.total ?? 0, skip + TAKE)) break
  }
  return folders
}
