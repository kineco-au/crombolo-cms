/**
 * Preview as a member of a group (story 443): in the preview's toolbar, anyone
 * previewing chooses whether the page is shown signed out or to a member of
 * groups they pick. The server keeps the choice in a cookie of this user's and
 * records each one in the audit log.
 */
import { callerOf, settled } from './api.js'

const read = callerOf('preview-member', { strict: true })
const choose = callerOf('preview-member', { otherwise: 'The choice was not kept.' })

/** The member groups, and which this user previews as a member of. */
export const readPreviewMember = async () => {
  const { ok, body } = await settled(read())
  return ok ? body : { groups: [], chosen: null }
}

/** Shows the page to a member of these groups' keys, or signed out with none. */
export const choosePreviewMember = (groups) => choose('', { method: 'PUT', body: { groups } })

/** The toolbar's words for who the page is shown to. Pure. */
export const visitorLabel = (chosen) =>
  chosen?.groups?.length
    ? `A member of ${chosen.groups.map((g) => g.name).join(', ')}`
    : 'Signed out'

/** What the switch says a stand-in member cannot show. */
export const STAND_IN_NOTE =
  'Parts that look the member up show what they show for a member the site does not know.'

export const PREVIEW_MEMBER_APP = {
  type: 'previewApp',
  alias: 'Crombolo.PreviewApps.Member',
  name: 'Crombolo Preview: Member',
  element: () => import('./preview-member-app.js'),
  weight: 305,
}

export const onInit = (_host, extensionRegistry) => {
  extensionRegistry.register(PREVIEW_MEMBER_APP)
}
