/**
 * How a row of Components whose modules are server code reads and changes them: listed and read
 * from the back office's own API at `<folder>`, saved through the components' file API as any
 * component is. Actions' (story 645), Routes' (story 767) and Middleware's (story 770).
 */
import { tellWorkspacesChanged, workspaceHeaders } from './workspace-client.js'

const base = () =>
  (document.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(/\/$/, '')

async function call(url, init = {}) {
  const response = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: { accept: 'application/json', ...workspaceHeaders(), ...init.headers },
  })
  const body = await response.json().catch(() => ({}))
  return { ok: response.ok, status: response.status, ...body }
}

const refused = (answer, otherwise) => ({
  ok: false,
  message:
    answer.detail ??
    answer.message ??
    (answer.status === 403 ? 'You are not allowed to do that.' : otherwise),
})

const withBody = (method, body) => ({
  method,
  ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
})

/** A change; once made, the workspace's marks and counts are read again. */
async function send(url, method, body, otherwise) {
  const answer = await call(url, withBody(method, body))
  if (answer.ok) tellWorkspacesChanged()
  return answer.ok ? { ok: true } : refused(answer, otherwise)
}

const NOT_SAVED = 'It could not be saved.'
const NOT_DONE = 'That could not be done.'

/** The modules under `components/<folder>/`. */
export function moduleFiles(folder) {
  const api = (path = '') => `${base()}/crombolo/api/${folder}${path}`
  const file = (path = '') =>
    `${base()}/management/api/v1/partial-view${path && `/${encodeURIComponent(`/${folder}/${path}`)}`}`
  return {
    list: () => call(api()),
    /** One module's text. */
    read: (path) => call(api(`?module=${encodeURIComponent(path)}`)),
    /** What a new module starts as. */
    readNew: () => call(api('?new')),
    /** Story 769: what nothing would answer were it, or its folder, deleted. */
    leaving: (path) => call(api(`?leaving=${encodeURIComponent(path)}`)),
    /** Asks what a save would be refused for, or asks first, and changes nothing. */
    check: (path, content) => call(api('/check'), withBody('POST', { path, content })),
    save: (path, content) => send(file(path), 'PUT', { content }, NOT_SAVED),
    /** Makes a module in the folder `parent`, `''` the top. */
    create: (parent, name, content) =>
      send(
        file(),
        'POST',
        { name, parent: { path: parent ? `/${folder}/${parent}` : `/${folder}` }, content },
        NOT_SAVED,
      ),
    rename: (path, name) => send(`${file(path)}/rename`, 'PUT', { name }, NOT_DONE),
    remove: (path) => send(file(path), 'DELETE', undefined, NOT_DONE),
    /** What only one row does, at `<folder>/<path>`. */
    act: (path, method, body) => send(api(`/${path}`), method, body, NOT_DONE),
    /** A folder made (`POST`), renamed (`PUT`) or deleted (`DELETE`), as Forms' are. */
    sendFolder: (method, body) => send(api('/folders'), method, body, NOT_DONE),
  }
}
