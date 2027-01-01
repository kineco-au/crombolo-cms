/**
 * Story 444: a site whose members another site holds. The Members section says where
 * they are kept. Renaming a member group first warns how many of this site's pages have
 * rules naming it, where that site is on a release before 0.115.0, which leaves its own
 * rules as they were. While that site isn't answering, the live side's one page stands in
 * for the section (story 545, `live-site-away.js`). docs/configuration.md, "Members held
 * by another site".
 */
import { callerOf } from './api.js'

/** Where members are kept, and whether that site answers; null when they are this site's own. */
export async function membersSource(send) {
  const answer = await callerOf('members-source', { send })().catch(() => null)
  return typeof answer?.source === 'string' ? answer : null
}

let current = null
const listeners = new Set()

/** The last answer on where members are kept, shared by everything that shows it. */
export const sourceState = {
  get: () => current,
  set(answer) {
    current = answer
    for (const listener of [...listeners]) listener(answer)
  },
  subscribe(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
}

/** How many of this site's pages have a rule naming the group. */
export const rulesNaming = (key, send) =>
  callerOf('member-groups', { send, strict: true })(`/${encodeURIComponent(key)}/rules`).catch(
    () => null,
  )

/** What the Members section says of where its members are. */
export const keptAtLine = (source) => `Members are kept at ${source}.`

/** The warning before a rename, when this site's rules name the group. */
export function renameWarning({ pages, from, to, source }) {
  const these = pages === 1 ? '1 page here has a rule' : `${pages} pages here have rules`
  return `${these} naming "${from}". ${pages === 1 ? 'It is' : 'They are'} changed to name "${to}", but its members can't open ${pages === 1 ? 'that page' : 'those pages'} at ${source} until that change arrives there.`
}

export const SOURCE_NOTICE = {
  type: 'sectionSidebarApp',
  alias: 'Crombolo.SectionSidebarApp.MembersSource',
  name: 'Crombolo Members Source',
  element: () => import('./members-source-notice.js'),
  weight: 1000,
  conditions: [{ alias: 'Umb.Condition.SectionAlias', match: 'Umb.Section.Members' }],
}

/** On a member's form: which of its type's fields the other site lacks (story 1282). */
export const LACKING_LINE = {
  type: 'workspaceFooterApp',
  alias: 'Crombolo.WorkspaceFooterApp.MemberFieldsLacking',
  name: 'Crombolo Member Fields Lacking Line',
  element: () => import('./members-lacking-line.js'),
  weight: 900,
  conditions: [{ alias: 'Umb.Condition.WorkspaceAlias', match: 'Umb.Workspace.Member' }],
}

/** What a member's form says of its type's fields that aren't there, or null for none. */
export const fieldsLackingOf = (answer, typeKey) =>
  (typeKey && answer?.lackingFields?.[String(typeKey).toLowerCase()]) || null

export const GROUP_SAVE = {
  type: 'workspaceAction',
  kind: 'default',
  alias: 'Crombolo.WorkspaceAction.MemberGroup.Save',
  name: 'Crombolo Save Member Group',
  overwrites: ['Umb.WorkspaceAction.MemberGroup.Save'],
  api: () => import('./members-source-save.js'),
  meta: { label: '#buttons_save', look: 'primary', color: 'positive' },
  conditions: [{ alias: 'Umb.Condition.WorkspaceAlias', match: 'Umb.Workspace.MemberGroup' }],
}

/** What the Members section becomes when another site holds the members. */
export function applyMembersSource(extensionRegistry, answer) {
  if (!answer?.source) return false
  sourceState.set(answer)
  extensionRegistry.register(SOURCE_NOTICE)
  extensionRegistry.register(GROUP_SAVE)
  extensionRegistry.register(LACKING_LINE)
  return true
}

export const onInit = async (_host, extensionRegistry) =>
  applyMembersSource(extensionRegistry, await membersSource())
