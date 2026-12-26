/**
 * Page tools in preview (stories 800 and 582): a switch in the preview's toolbar, for whoever works
 * on pages: *Edit*, *Data* and *Head*, and with Code what drew the page. The server keeps the choice
 * in a cookie of this user's. On, the page in the frame says which report is its own, and the panel
 * shows it.
 * docs/rendering.md, "Page tools".
 */
import { callerAt, callerOf, managementUrl, settled } from './api.js'

const read = callerOf('preview', { strict: true })
const choose = callerOf('preview', { otherwise: 'The choice was not kept.' })
const enter = callerAt(managementUrl, { workspace: true })

/**
 * `{ allowed, code, on, apps? }`: whether this user may have the tools here, with those that need Code,
 * and has them on; and the origins of the site's own apps, which a preview may show.
 */
export const readDeveloperTools = async () => {
  const { ok, body } = await settled(read('/developer-tools'))
  return ok ? body : { allowed: false, code: false, on: false }
}

export const switchDeveloperTools = (on) =>
  choose('/developer-tools', { method: 'PUT', body: { on } })

/** Puts this browser's preview in the tab's workspace, or in Main. */
export const enterPreview = (page) =>
  settled(
    enter(`/document/${encodeURIComponent(page)}/preview-url?providerAlias=umbDocumentUrlProvider`),
  )

/** What drew a page, by its report's id; undefined once it is gone. */
export const readReport = async (id) => {
  const { ok, body } = await settled(read(`/report/${encodeURIComponent(id)}`))
  return ok ? body : undefined
}

/** The report of a page the site's app draws, from what the app says of it; undefined for no page of the site's. */
export const readAppPage = async (page) => {
  const { ok, body } = await settled(read('/app-page', { method: 'POST', body: page }))
  return ok ? body : undefined
}

/** What this person's posts in a preview did, newest first; undefined where it could not be read. */
export const readActivity = async (workspace) => {
  const { ok, body } = await settled(read(`/activity?workspace=${encodeURIComponent(workspace)}`))
  return ok ? body.posts : undefined
}

export const DEVELOPER_TOOLS_APP = {
  type: 'previewApp',
  alias: 'Crombolo.PreviewApps.DeveloperTools',
  name: 'Crombolo Preview: Page tools',
  element: () => import('./developer-tools-app.js'),
  // Before the sizes, the first of Umbraco's own.
  weight: 410,
  meta: { staysInBar: true },
}

export const onInit = (_host, extensionRegistry) => {
  extensionRegistry.register(DEVELOPER_TOOLS_APP)
  import('./preview-bar.js')
}
