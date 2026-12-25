/**
 * Story 747: the forms that are components, at <backoffice>/crombolo/api/site-forms: what *New
 * form* offers and its making, and a form's file with what its panel says. The file is saved and
 * deleted through the components' file API, as any component is.
 */
import { answered, callerAt, callerOf, managementUrl, notAllowedOr, settled } from './api.js'
import { coveredFetch } from './covered-fetch.js'
import { tellWorkspacesChanged } from './workspace-client.js'

const shared = { workspace: true, send: coveredFetch }
const read = callerOf('site-forms', { ...shared, otherwise: '' })

const refusedAs = (otherwise) => ({
  ...shared,
  reads: ['detail', 'message'],
  otherwise: notAllowedOr(otherwise),
})
const files = () => managementUrl('/partial-view')
const make = callerOf('site-forms', refusedAs('It could not be made.'))
const save = callerAt(files, refusedAs('It could not be saved.'))
const remove = callerAt(files, refusedAs('That could not be done.'))
const file = (path) => `/${encodeURIComponent(`/${path}`)}`

/** Told on `window` once a form is made, saved or deleted, so the tree and the list read again. */
const changed = () => {
  tellWorkspacesChanged()
  window.dispatchEvent(new Event('crombolo:definitions-changed'))
}

/** The types and actions *New form* offers, and why it may not be made here. */
export const newFormChoices = () => answered(read('/new'))

/** Makes a form; answers its file's path. */
export async function makeForm(asked) {
  const { ok, message, body } = await settled(make('/new', { method: 'POST', body: asked }))
  if (!ok) return { ok, message }
  changed()
  return { ok, path: body.path }
}

/** A form's file, with what its panel says of it. */
export const readSiteForm = (path) => answered(read(`/file?path=${encodeURIComponent(path)}`))

/** What a form's panel says of its file as it is being changed. */
export const saidOfForm = (path, content) =>
  answered(read('/file', { method: 'POST', body: { path, content } }))

export async function saveSiteForm(path, content) {
  const { ok, message } = await settled(save(file(path), { method: 'PUT', body: { content } }))
  if (!ok) return { ok, message }
  changed()
  return { ok }
}

export async function deleteSiteForm(path) {
  const { ok, message } = await settled(remove(file(path), { method: 'DELETE' }))
  if (!ok) return { ok, message }
  changed()
  return { ok }
}

/** The data types a visitor can fill in, each with its kind of input. */
export const listFormInputs = async () => (await answered(read('/inputs'))).items ?? []
