/**
 * Received files on the live side (story 548): read through this site
 * (`<backoffice>/crombolo/api/live/received…`), and a copy added to this site's media. The copy
 * goes where an upload by the person goes on this side, so its call, and the folders offered,
 * carry this side's workspace for the tab even though the page is on the live side.
 */
import { callerAt, managementUrl, workspaceHeaders } from './api.js'
import { liveAddress, problemOf, readLive } from './live-reads.js'
import { foldersOf, moreFolders } from './received-files-model.js'

/** A page of the list, newest first. */
export const listReceived = (query) => readLive('received', query)

/** The file's address through this site, for a download or a preview. */
export const receivedFileUrl = (id) => liveAddress(`received/${encodeURIComponent(id)}/file`)

/**
 * Makes a copy as a media item on this site, in `folder` (a key, or null for the top).
 * Answers `{ key, name, folder, link }`; throws with the reason in words.
 */
export async function addToLibrary(id, folder) {
  const add = callerAt(() => liveAddress(`received/${encodeURIComponent(id)}/library`), {
    reads: ['title'],
    otherwise: 'This couldn’t be added',
  })
  try {
    return await add('', {
      method: 'POST',
      headers: workspaceHeaders(undefined, 'here'),
      body: { folder },
    })
  } catch (error) {
    throw error.status === undefined ? problemOf(503, null) : error
  }
}

const TAKE = 100

const readMedia = callerAt(() => managementUrl('/tree/media'), {
  reads: [],
  otherwise: 'The folders couldn’t be read',
  strict: true,
})

/** The folders in a folder of this side's media (`parent` null for the top), as this tab sees them. */
export async function mediaFolders(parent) {
  const folders = []
  for (let skip = 0; skip < TAKE * 20; skip += TAKE) {
    const path = parent
      ? `/children?parentId=${encodeURIComponent(parent)}&skip=${skip}&take=${TAKE}`
      : `/root?skip=${skip}&take=${TAKE}`
    const page = await readMedia(path, { headers: workspaceHeaders(undefined, 'here') })
    folders.push(...foldersOf(page.items))
    if (!moreFolders(page.items, page.total ?? 0, skip + TAKE)) break
  }
  return folders
}
