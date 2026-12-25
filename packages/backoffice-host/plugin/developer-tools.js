/**
 * The developer tools in preview (story 800): a switch in the preview's toolbar, for whoever may
 * ask what drew a page. The server keeps the choice in a cookie of this user's. On, the page in
 * the frame says which report is its own, and the panel shows it.
 * docs/rendering.md, "Developer tools in preview".
 */
import { callerOf, settled } from './api.js'

const read = callerOf('preview', { strict: true })
const choose = callerOf('preview', { otherwise: 'The choice was not kept.' })

/** `{ allowed, on }`: whether this user may have the tools here, and has them on. */
export const readDeveloperTools = async () => {
  const { ok, body } = await settled(read('/developer-tools'))
  return ok ? body : { allowed: false, on: false }
}

export const switchDeveloperTools = (on) =>
  choose('/developer-tools', { method: 'PUT', body: { on } })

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
  name: 'Crombolo Preview: Developer tools',
  element: () => import('./developer-tools-app.js'),
  weight: 304,
}

export const onInit = (_host, extensionRegistry) => {
  extensionRegistry.register(DEVELOPER_TOOLS_APP)
}
