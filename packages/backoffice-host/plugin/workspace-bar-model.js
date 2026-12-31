/**
 * Story 793: what a page's or Library item's bottom bar holds in a workspace (`workspace-bar.js`),
 * what its screen says of it, and what publishing the workspace says it does. Its pages go live
 * with it, so nothing there publishes one alone: *Save* is the main button, and a menu holds
 * *Unpublish* or *Bring back*, one the workspace made having neither. Nor has it a time of its
 * own (story 788): the workspace is scheduled.
 */
import { IN_WORKSPACE } from './main-read-only-model.js'

export const LIVE_CONDITION = 'Crombolo.Condition.LiveInWorkspace'

export const LIVE_WORDS = {
  more: 'More',
  save: 'Save',
  unpublish: 'Unpublish',
  bringBack: 'Bring back',
  notLive: 'Not live',
  comesDown: (workspace) => `Comes down when ${workspace} is published`,
  goesLive: (workspace) => `Goes live when ${workspace} is published`,
  nowLive: (n, workspace) =>
    `${n} page${n === 1 ? ' now goes' : 's now go'} live with ${workspace}`,
  ok: 'OK',
  arrives: (names) =>
    `${names.length} arrive${names.length === 1 ? 's' : ''} not live: ${names.join(', ')}`,
}

/** Story 1121: what someone is told once, whose drafts in Main were moved at the upgrade. */
export const MOVED_WORDS = {
  title: 'Your drafts have moved',
  timesOnly: 'Your scheduled pages have moved',
  holds: ({ items, pages }) => {
    const [n, one] = items === pages ? [pages, 'page'] : [items, 'item']
    return `Workspace · ${n} ${one}${n === 1 ? '' : 's'}`
  },
  scheduled: (n) => `${n} scheduled change${n === 1 ? '' : 's'}`,
  fromTimes: 'From your pages’ times',
  open: 'Open',
  show: 'Show',
  close: 'Close',
}

/**
 * Story 906: the back office's own actions no workspace takes, shown in Main alone: folders made,
 * renamed, moved and deleted, a type moved in its tree, and what is done to a member type.
 */
export const MAIN_ALONE = [
  ...['Rename', 'MoveTo', 'Trash', 'Delete'].map(
    (does) => `Umb.EntityAction.ElementFolder.${does}`,
  ),
  'Umb.EntityCreateOptionAction.ElementFolder',
  ...[
    ['DocumentType', 'Rename'],
    ['MediaType', 'Update'],
    ['MemberType', 'Update'],
    ['DataType', 'Rename'],
    ['DocumentBlueprint', 'Rename'],
  ].flatMap(([type, rename]) => [
    `Umb.EntityCreateOptionAction.${type}.Folder`,
    `Umb.EntityAction.${type}.Folder.${rename}`,
    `Umb.EntityAction.${type}.Folder.MoveTo`,
    `Umb.EntityAction.${type}.Folder.Delete`,
    `Umb.EntityAction.${type}.MoveTo`,
  ]),
  ...['PartialView', 'Script', 'Stylesheet'].flatMap((file) => [
    `Umb.EntityCreateOptionAction.${file}.Folder`,
    `Umb.EntityAction.${file}.Folder.Delete`,
  ]),
  ...['DuplicateTo', 'Import', 'Delete'].map((does) => `Umb.EntityAction.MemberType.${does}`),
  'Umb.EntityCreateOptionAction.MemberType.Default',
]

/**
 * How a page stands in its workspace, from the server's answer and the language it is open in:
 * the menu it has, whether it is tagged as not live in Main, and which way it goes. Pure.
 *
 * @param {{ made?: boolean, live?: boolean, was?: boolean, workspace?: string, cultures?: Array<{ culture: string, live: boolean, was: boolean, made: boolean }>, may?: { unpublish?: boolean, bringBack?: boolean } } | undefined} answer
 * @param {string | null} [culture]
 */
export function standingOf(answer, culture = null) {
  const none = { menu: undefined, tag: false, line: undefined }
  if (!answer || answer.made) return none
  const own = (answer.cultures ?? []).find(
    (c) => c.culture.toLowerCase() === String(culture ?? '').toLowerCase(),
  )
  if ((answer.cultures ?? []).length > 0 && culture && !own) return none
  if (own?.made) return none
  const { live, was } = own ?? answer
  const may = answer.may ?? {}
  const menu = live ? 'unpublish' : 'bring-back'
  const allowed = live ? may.unpublish : may.bringBack
  return {
    menu: allowed ? menu : undefined,
    tag: !was,
    line:
      live === was
        ? undefined
        : (live ? LIVE_WORDS.goesLive : LIVE_WORDS.comesDown)(answer.workspace ?? ''),
  }
}

/** Whether the bar shows what `match` names, for how the page stands. Pure. */
export function barShows(standing, match) {
  if (match === 'menu') return standing.menu !== undefined
  return standing.menu === match
}

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

const FILE_KINDS = [
  [/(^|\/)media-types\//, 'media type'],
  [/(^|\/)content-types\/.*\.type\.ts$/, 'content type'],
  [/(^|\/)data-types\//, 'data type'],
  [/(^|\/)forms\/.*\.ts$/, 'form'],
  [/(^|\/)actions\//, 'action'],
  [/\.css$/, 'stylesheet'],
  [/\.tsx$/, 'component'],
]

/** What it holds besides pages, counted by kind: media, moves and deletes, and files. Pure. */
export function alsoWords({ images = 0, files = 0, moved = 0, deleted = 0, paths = [] }) {
  const kinds = new Map()
  for (const path of paths) {
    const kind = FILE_KINDS.find(([at]) => at.test(String(path)))?.[1] ?? 'other change'
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1)
  }
  return [
    images > 0 ? count(images, 'image') : '',
    files > 0 ? count(files, 'file') : '',
    ...[...kinds].map(([kind, n]) => count(n, kind)),
    moved > 0 ? `${moved} moved` : '',
    deleted > 0 ? `${deleted} deleted` : '',
  ]
    .filter(Boolean)
    .join(', ')
}

/** The first two names of several, and how many more. Pure. */
export function shortNames(names) {
  if (names.length <= 3) return names.join(', ')
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`
}

/** The aliases of one bar's menu and *Save*, by the kind Umbraco names it by. Pure. */
const barActions = (name) => {
  const at = `Crombolo.WorkspaceAction.${name}`
  return { more: `${at}.MoreInWorkspace`, save: `${at}.SaveInWorkspace` }
}

/** The aliases of both bars' buttons. */
export const WORKSPACE_BAR_ACTIONS = ['Document', 'Element'].flatMap((name) =>
  Object.values(barActions(name)),
)

/** The bars' buttons and menus, given their condition's, actions' and element's classes. Pure. */
export function workspaceBarManifests(apis) {
  const kinds = [
    { name: 'Document', may: [] },
    {
      name: 'Element',
      may: [{ alias: 'Umb.Condition.UserPermission.Element', allOf: ['Umb.Element.Update'] }],
    },
  ]
  const out = [
    {
      type: 'condition',
      alias: LIVE_CONDITION,
      name: 'Crombolo Live In Workspace Condition',
      api: apis.condition,
    },
  ]
  for (const { name, may } of kinds) {
    const conditions = [
      { alias: 'Umb.Condition.WorkspaceAlias', match: `Umb.Workspace.${name}` },
      { alias: 'Umb.Condition.EntityIsNotTrashed' },
      { alias: IN_WORKSPACE, match: true },
    ]
    const { more, save: saveHere } = barActions(name)
    const save = `Umb.WorkspaceAction.${name}.Save`
    const item = (does, label, weight) => ({
      type: 'workspaceActionMenuItem',
      kind: 'default',
      alias: `${more}:${does}`,
      name: `Crombolo ${name} ${label} In Workspace`,
      weight,
      api: apis.item,
      forWorkspaceActions: more,
      meta: { label, does, element: name === 'Element' },
      conditions: [{ alias: LIVE_CONDITION, match: does }],
    })
    out.push(
      {
        type: 'workspaceAction',
        kind: 'default',
        alias: more,
        name: `Crombolo ${name} More In Workspace`,
        weight: 100,
        api: apis.more,
        element: apis.element,
        meta: { label: LIVE_WORDS.more, look: 'outline', mode: 'menu', symbol: true },
        conditions: [...conditions, { alias: LIVE_CONDITION, match: 'menu' }],
      },
      item('unpublish', LIVE_WORDS.unpublish, 30),
      item('bring-back', LIVE_WORDS.bringBack, 20),
      {
        type: 'workspaceAction',
        kind: 'default',
        alias: saveHere,
        name: `Crombolo ${name} Save In Workspace`,
        overwrites: [save],
        // Last in the bar, after Save and preview.
        weight: 70,
        api: apis.save,
        element: apis.element,
        meta: {
          label: LIVE_WORDS.save,
          look: 'primary',
          color: 'positive',
          inner: save,
        },
        conditions: [...conditions, ...may],
      },
    )
  }
  return out
}
