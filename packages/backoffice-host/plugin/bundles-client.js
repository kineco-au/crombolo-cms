/**
 * Reads and drives the Bundles endpoints the server keeps at
 * <backoffice>/crombolo/api/extensions/*. The session cookie carries the auth.
 */
import { apiUrl, callerOf } from './api.js'

const says = { reads: [], otherwise: (status) => `bundles responded ${status}` }
const call = callerOf('extensions', says)
const callInWorkspace = callerOf('extensions', { ...says, workspace: true })

/** A 400 is an answer too; any other refusal is thrown. */
const json = (path, init) =>
  call(path, init).catch((error) => {
    if (error.status === 400) return error.body
    throw error
  })

/** Story 544: a locked site's or a workspace's refusal of a setting says why, so it is one too. */
const jsonInWorkspace = (path, init) =>
  callInWorkspace(path, init).catch((error) => {
    if (error.status === 400 || error.body?.message) return error.body
    throw error
  })

export const searchMarketplace = (query) =>
  json(`/marketplace${query ? `?q=${encodeURIComponent(query)}` : ''}`)

export const listInstalled = () => jsonInWorkspace('/installed')

/** Where a version was built, and whether this site would install it (story 060). */
export const bundleSignature = (name, version) =>
  json(
    `/signature?name=${encodeURIComponent(name)}${version ? `&version=${encodeURIComponent(version)}` : ''}`,
  )

/** What upgrading an installed extension replaces that this site changed since install (story 459). */
export const upgradePreview = (name) => json(`/installed/${encodeURIComponent(name)}/upgrade`)

/** `settings` are saved once it is installed: the layout picked for its page templates (story 312). */
export const installBundle = (
  name,
  version,
  applyContent = true,
  grant = [],
  settings = undefined,
) =>
  json('/install', {
    method: 'POST',
    body: { name, version, applyContent, grant, settings },
  })

/** Turns an installed bundle's server features off until it is enabled again (story 225). */
export const disableBundle = (id) => json('/disable', { method: 'POST', body: { id } })

/** Grants an installed extension exactly what it asks for, and whom it acts for (story 309). */
export const grantBundle = (id, grant) => json('/grant', { method: 'POST', body: { id, grant } })

/** Saves an extension's settings: `null` takes one back to its default (story 310). */
export const saveSettings = (id, values) =>
  jsonInWorkspace('/settings', { method: 'POST', body: { id, values } })

/** Turns a disabled bundle's server features back on. */
export const enableBundle = (id) => json('/enable', { method: 'POST', body: { id } })

/** Removes an extension; its data and the content it added stay unless asked (story 328). */
export const uninstallBundle = (name, { dropData = false, dropContent = false } = {}) =>
  json('/uninstall', { method: 'POST', body: { name, dropData, dropContent } })

/** What the site's host carries out for its extensions, or did last (story 824). */
export const listJobs = () => json('/jobs')

/** Ends a job the host no longer answers about. */
export const giveUpJob = (id) =>
  call('/give-up', { method: 'POST', body: { id } }).catch((error) => {
    if (error.body?.message) return error.body
    throw error
  })

/** Deletes the data an extension removed earlier left behind (story 328). */
export const dropLeftData = (id) => json('/drop-left-data', { method: 'POST', body: { id } })

/** Where a created bundle's package downloads from, with `?withMedia=true` to carry its media files. */
export const createdDownloadUrl = (id, query = '') =>
  apiUrl('extensions', `/created/${encodeURIComponent(id)}/download${query}`)

/**
 * What a download says of the items in it that were never published, and of the pages for members
 * whoever asked may not see; nothing for none. Pure.
 */
export const downloadSaid = ({ drafts = 0, membersLeftOut = 0 }) => {
  const says = [
    ...(drafts > 0
      ? [
          `${drafts === 1 ? '1 item in it was' : `${drafts} items in it were`} never published, and ${drafts === 1 ? 'is a draft' : 'are drafts'}.`,
        ]
      : []),
    ...(membersLeftOut > 0
      ? [
          `${membersLeftOut === 1 ? '1 page in it is' : `${membersLeftOut} pages in it are`} for certain members, who are left out as you may not see members.`,
        ]
      : []),
  ]
  return says.length > 0 ? ['Downloaded.', ...says].join(' ') : ''
}

/** The npm package a created bundle downloads as. */
export const readCreatedPackage = (id) => json(`/created/${encodeURIComponent(id)}/package`)

export const saveCreatedPackage = (id, pkg) =>
  json(`/created/${encodeURIComponent(id)}/package`, { method: 'PUT', body: pkg })

/** The site's forms, approval workflows and user groups a created bundle can carry (story 226). */
export const schemaChoices = () => json('/schema')

/** What a set of picks carries: the picks, and what they bring. */
export const carriedSchema = (picks) => json('/schema/carried', { method: 'POST', body: picks })

export const readSchemaPicks = (id) => json(`/created/${encodeURIComponent(id)}/schema`)

export const saveSchemaPicks = (id, picks) =>
  json(`/created/${encodeURIComponent(id)}/schema`, { method: 'PUT', body: picks })

/** What one extension did (story 327): its counts by kind and the people it acted for. */
export const activitySummary = (id) => json(`/installed/${encodeURIComponent(id)}/activity/summary`)

/** A page of what it did, newest first, below `before`, with the filters given. */
export const activityPage = (id, { before, kind, person } = {}) => {
  const query = new URLSearchParams({ limit: '50' })
  if (before !== undefined) query.set('before', String(before))
  if (kind) query.set('kind', kind)
  if (person) query.set('person', person)
  return json(`/installed/${encodeURIComponent(id)}/activity?${query}`)
}

/** Where the same, as a CSV file, is served. */
export const activityCsvUrl = (id, { kind, person } = {}) => {
  const query = new URLSearchParams()
  if (kind) query.set('kind', kind)
  if (person) query.set('person', person)
  return apiUrl(
    'extensions',
    `/installed/${encodeURIComponent(id)}/activity.csv${query.size ? `?${query}` : ''}`,
  )
}
