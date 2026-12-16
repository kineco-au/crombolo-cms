/**
 * Says how many pages a delete takes with one made in the tab's workspace (story 606): they
 * were never live, so none goes to the recycle bin. The confirmation is the fork's, which
 * asks `umbCromboloHooks.trashNote`.
 */
import { currentWorkspace, headerFor, workspacesApi } from './workspace-client.js'

/** What the confirmation adds for `pages` beneath; nothing for none. Pure. */
export const trashNoteFor = (pages) =>
  pages > 0
    ? `The ${pages === 1 ? 'page' : `${pages} pages`} beneath it ${pages === 1 ? 'is' : 'are'} deleted too. This can't be undone.`
    : undefined

export async function trashNote(unique, api = workspacesApi, chosen = currentWorkspace()) {
  let key = headerFor(chosen, false)
  if (!key && chosen?.key !== 'shared') {
    const mine = await api.mine()
    if (mine.required) key = mine.workspace?.key
  }
  return key ? trashNoteFor((await api.beneath(key, unique)).pages ?? 0) : undefined
}

export const onInit = async () => {
  const { umbCromboloHooks } = await import('@umbraco-cms/backoffice/extension-registry')
  umbCromboloHooks.trashNote = (entityType, unique) =>
    entityType === 'document' ? trashNote(unique) : Promise.resolve(undefined)
}
