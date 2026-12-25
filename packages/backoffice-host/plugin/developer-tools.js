/**
 * Page tools in preview (stories 800 and 582): a switch in the preview's toolbar, for whoever works
 * on pages: *Edit*, *Data* and *Head*, and with Code what drew the page. The server keeps the choice
 * in a cookie of this user's. On, the page in the frame says which report is its own, and the panel
 * shows it.
 * docs/rendering.md, "Page tools".
 */
import { callerOf, managementUrl, settled, workspaceHeaders } from './api.js'

const read = callerOf('preview', { strict: true })
const choose = callerOf('preview', { otherwise: 'The choice was not kept.' })

/** `{ allowed, code, on }`: whether this user may have the tools here, with those that need Code, and has them on. */
export const readDeveloperTools = async () => {
  const { ok, body } = await settled(read('/developer-tools'))
  return ok ? body : { allowed: false, code: false, on: false }
}

export const switchDeveloperTools = (on) =>
  choose('/developer-tools', { method: 'PUT', body: { on } })

/** Puts this browser's preview in the tab's workspace, or in Main. */
export const enterPreview = (page) =>
  fetch(
    managementUrl(
      `/document/${encodeURIComponent(page)}/preview-url?providerAlias=umbDocumentUrlProvider`,
    ),
    { credentials: 'include', headers: workspaceHeaders() },
  )

/** What drew a page, by its report's id; undefined once it is gone. */
export const readReport = async (id) => {
  const { ok, body } = await settled(read(`/report/${encodeURIComponent(id)}`))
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
