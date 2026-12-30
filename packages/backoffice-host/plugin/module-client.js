/**
 * How a row of Components whose modules are server code reads and changes them: listed and read
 * from the back office's own API at `<folder>`, saved through the components' file API as any
 * component is. Actions' (story 645), Routes' (story 767) and Middleware's (story 770).
 */
import { answered, callerAt, callerOf, managementUrl, notAllowedOr, settled } from './api.js'
import { coveredFetch } from './covered-fetch.js'
import { tellWorkspacesChanged } from './workspace-client.js'

const NOT_SAVED = 'It could not be saved.'
const NOT_DONE = 'That could not be done.'

const refusedAs = (otherwise) => ({
  workspace: true,
  send: coveredFetch,
  reads: ['detail', 'message'],
  otherwise: notAllowedOr(otherwise),
})

/** A change; once made, the workspace's marks and counts are read again. */
async function send(call) {
  const { ok, message } = await settled(call)
  if (ok) tellWorkspacesChanged()
  return ok ? { ok } : { ok, message }
}

/** The modules under `components/<folder>/`. */
export function moduleFiles(folder) {
  const read = callerOf(folder, { workspace: true, otherwise: '' })
  const change = callerOf(folder, refusedAs(NOT_DONE))
  const files = () => managementUrl('/partial-view')
  const save = callerAt(files, refusedAs(NOT_SAVED))
  const move = callerAt(files, refusedAs(NOT_DONE))
  const file = (path) => `/${encodeURIComponent(`/${folder}/${path}`)}`
  return {
    list: () => answered(read()),
    /** One module's text. */
    read: (path) => answered(read(`?module=${encodeURIComponent(path)}`)),
    /** What a new module starts as. */
    readNew: () => answered(read('?new')),
    /** Story 769: what nothing would answer were it, or its folder, deleted. */
    leaving: (path) => answered(read(`?leaving=${encodeURIComponent(path)}`)),
    /** Asks what a save would be refused for, or asks first, and changes nothing. */
    check: (path, content) => answered(read('/check', { method: 'POST', body: { path, content } })),
    save: (path, content) => send(save(file(path), { method: 'PUT', body: { content } })),
    /** Makes a module in the folder `parent`, `''` the top. */
    create: (parent, name, content) =>
      send(
        save('', {
          method: 'POST',
          body: { name, parent: { path: parent ? `/${folder}/${parent}` : `/${folder}` }, content },
        }),
      ),
    rename: (path, name) => send(move(`${file(path)}/rename`, { method: 'PUT', body: { name } })),
    remove: (path) => send(move(file(path), { method: 'DELETE' })),
    /** What only one row does, at `<folder>/<path>`. */
    act: (path, method, body) => send(change(`/${path}`, { method, body })),
    /** A folder made (`POST`), renamed (`PUT`) or deleted (`DELETE`), as Forms' are. */
    sendFolder: (method, body) => send(change('/folders', { method, body })),
  }
}
