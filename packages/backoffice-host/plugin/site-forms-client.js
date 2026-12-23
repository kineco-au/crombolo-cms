/**
 * Story 747: the forms that are components, at <backoffice>/crombolo/api/site-forms: what *New
 * form* offers and its making, and a form's file with what its panel says. The file is saved and
 * deleted through the components' file API, as any component is.
 */
import { coveredFetch } from './covered-fetch.js'
import { tellWorkspacesChanged, workspaceHeaders } from './workspace-client.js'

const base = () =>
  (document.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(/\/$/, '')

const api = (path) => `${base()}/crombolo/api/site-forms/${path}`
const fileApi = (path) =>
  `${base()}/management/api/v1/partial-view/${encodeURIComponent(`/${path}`)}`

/** Told on `window` once a form is made, saved or deleted, so the tree and the list read again. */
const changed = () => {
  tellWorkspacesChanged()
  window.dispatchEvent(new Event('crombolo:definitions-changed'))
}

async function call(url, method = 'GET', body = undefined) {
  const response = await coveredFetch(url, {
    method,
    credentials: 'include',
    headers: {
      accept: 'application/json',
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...workspaceHeaders(),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const answer = await response.json().catch(() => ({}))
  return { ok: response.ok, status: response.status, ...answer }
}

const refused = (answer, otherwise) => ({
  ok: false,
  message:
    answer.detail ??
    answer.message ??
    (answer.status === 403 ? 'You are not allowed to do that.' : otherwise),
})

/** The types and actions *New form* offers, and why it may not be made here. */
export const newFormChoices = () => call(api('new'))

/** Makes a form; answers its file's path. */
export async function makeForm(asked) {
  const answer = await call(api('new'), 'POST', asked)
  if (!answer.ok) return refused(answer, 'It could not be made.')
  changed()
  return { ok: true, path: answer.path }
}

/** A form's file, with what its panel says of it. */
export const readSiteForm = (path) => call(api(`file?path=${encodeURIComponent(path)}`))

/** What a form's panel says of its file as it is being changed. */
export const saidOfForm = (path, content) => call(api('file'), 'POST', { path, content })

export async function saveSiteForm(path, content) {
  const answer = await call(fileApi(path), 'PUT', { content })
  if (!answer.ok) return refused(answer, 'It could not be saved.')
  changed()
  return { ok: true }
}

export async function deleteSiteForm(path) {
  const answer = await call(fileApi(path), 'DELETE')
  if (!answer.ok) return refused(answer, 'That could not be done.')
  changed()
  return { ok: true }
}

/** The data types a visitor can fill in, each with its kind of input. */
export const listFormInputs = async () => (await call(api('inputs'))).items ?? []
