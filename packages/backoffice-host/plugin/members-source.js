/**
 * Story 444: a site whose members another site holds. The Members section says where
 * they are kept, and, while that site isn't answering, says so with Try again. Renaming
 * a member group first warns how many of this site's pages have rules naming it: those
 * rules are rewritten here, and reach the other site with the next change.
 *
 * Story 461: while it isn't answering, the Members and Member groups lists and a
 * member's editor are replaced by the same line and Try again, and come back once it
 * answers. docs/configuration.md, "Members held by another site".
 */

const base = () =>
  (globalThis.document?.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(
    /\/$/,
    '',
  )

export const SOURCE_ENDPOINT = () => `${base()}/crombolo/api/members-source`

/** Where members are kept, and whether that site answers; null when they are this site's own. */
export async function membersSource(fetcher = fetch) {
  const response = await fetcher(SOURCE_ENDPOINT(), {
    credentials: 'include',
    headers: { accept: 'application/json' },
  }).catch(() => undefined)
  if (!response?.ok) return null
  const answer = await response.json().catch(() => ({}))
  return typeof answer?.source === 'string' ? answer : null
}

let current = null
const listeners = new Set()

/** Story 461: the last answer on where members are kept, shared by everything that shows it. */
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

/** How long an answer is shared before a screen opening asks again. */
export const CHECK_SHARED_MS = 2000

let asking
let askedAt = 0

/** Asks where members are kept and whether that site answers, sharing one recent answer. */
export function checkSource(options = {}) {
  const now = Date.now()
  if (!options.fresh && asking && now - askedAt < CHECK_SHARED_MS) return asking
  askedAt = now
  asking = membersSource(options.fetcher).then((answer) => {
    sourceState.set(answer)
    return answer
  })
  return asking
}

/**
 * Whether a screen shows for this answer: those that need the other site until it is
 * known not to answer, the line in their place only then. Pure.
 */
export const shownFor = (answer, needsAnswering) => (answer?.answering !== false) === needsAnswering

/** How many of this site's pages have a rule naming the group. */
export async function rulesNaming(key, fetcher = fetch) {
  const response = await fetcher(
    `${base()}/crombolo/api/member-groups/${encodeURIComponent(key)}/rules`,
    { credentials: 'include', headers: { accept: 'application/json' } },
  ).catch(() => undefined)
  if (!response?.ok) return null
  return response.json().catch(() => null)
}

/** What the Members section says of where its members are. */
export const keptAtLine = (source) => `Members are kept at ${source}.`

/** What it says while that site isn't answering. */
export const notAnsweringLine = (source) => `Members are kept at ${source}, which isn't answering.`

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

export const SOURCE_CONDITION = {
  type: 'condition',
  alias: 'Crombolo.Condition.MembersSource',
  name: 'Crombolo Members Source Answering',
  api: () => import('./members-source-condition.js'),
}

/** The lists that need the other site, shown only while it answers. */
export const NEEDS_SOURCE = [
  'Umb.WorkspaceView.MemberRoot.Collection',
  'Umb.WorkspaceView.MemberGroupRoot.Collection',
]

const awayView = (workspace, name) => ({
  type: 'workspaceView',
  alias: `Crombolo.WorkspaceView.${name}.MembersSourceAway`,
  name: `Crombolo ${name} Members Source Away`,
  element: () => import('./members-source-away.js'),
  weight: 1000,
  meta: { label: 'Unavailable', pathname: 'unavailable', icon: 'icon-alert' },
  conditions: [
    { alias: 'Umb.Condition.WorkspaceAlias', match: workspace },
    { alias: SOURCE_CONDITION.alias, answering: false },
  ],
})

/** The line and Try again in place of the Members and Member groups lists. */
export const AWAY_VIEWS = [
  awayView('Umb.Workspace.MemberRoot', 'MemberRoot'),
  awayView('Umb.Workspace.MemberGroupRoot', 'MemberGroupRoot'),
]

/** A member's editor, which puts the line in place of the form. */
export const MEMBER_AWAY = {
  type: 'workspaceContext',
  alias: 'Crombolo.WorkspaceContext.MemberSourceAway',
  name: 'Crombolo Member Source Away',
  api: () => import('./members-source-member.js'),
  conditions: [{ alias: 'Umb.Condition.WorkspaceAlias', match: 'Umb.Workspace.Member' }],
}

/**
 * The line in place of an editor's route. Its parameters are renamed: the router keeps
 * routes whose paths it already has, and would leave the editor showing. Pure.
 */
export const awayRoute = (route) => ({
  path: route.path.replace(/:(\w+)/g, ':$1Away'),
  component: () => import('./members-source-away.js'),
})

/** What the Members section becomes when another site holds the members. */
export function applyMembersSource(extensionRegistry, answer) {
  if (!answer?.source) return false
  sourceState.set(answer)
  extensionRegistry.register(SOURCE_NOTICE)
  extensionRegistry.register(GROUP_SAVE)
  extensionRegistry.register(SOURCE_CONDITION)
  for (const alias of NEEDS_SOURCE)
    extensionRegistry.appendCondition(alias, { alias: SOURCE_CONDITION.alias, answering: true })
  for (const view of AWAY_VIEWS) extensionRegistry.register(view)
  extensionRegistry.register(MEMBER_AWAY)
  return true
}

export const onInit = async (_host, extensionRegistry) =>
  applyMembersSource(extensionRegistry, await membersSource())
