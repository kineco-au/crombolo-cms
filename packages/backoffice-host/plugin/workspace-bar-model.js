/**
 * Story 793: what a page's or Library item's bottom bar holds in a workspace (`workspace-bar.js`),
 * what its screen says of it, and what publishing the workspace says it does. Its pages go live
 * with it, so nothing there publishes one alone: *Save* is the main button, and a menu holds
 * *Unpublish* or *Bring back*, one the workspace made having neither. Nor has it a time of its
 * own (story 788): the workspace is scheduled.
 */
import { COVERED_SAVE_WORDS } from './covered-save-model.js'
import { PUBLISH_ALONE_ACTIONS } from './publish-alone.js'

export const LIVE_CONDITION = 'Crombolo.Condition.LiveInWorkspace'

export const LIVE_WORDS = {
  more: 'More',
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

/** The ways to publish one page or item, which are Main's alone. */
export const PUBLISHES_ONE = [
  ...['Document', 'Element'].flatMap((name) => [
    `Umb.WorkspaceAction.${name}.SaveAndPublish`,
    `Umb.EntityAction.${name}.Publish`,
    `Umb.EntityBulkAction.${name}.Publish`,
  ]),
  ...PUBLISH_ALONE_ACTIONS,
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

/** A page's name, with its languages where they do not all go the same way. Pure. */
const namedIn = (page, which) => {
  const { cultures } = page[which] ?? {}
  const ways = ['publish', 'unpublish', 'stays', 'scheduled'].filter((way) => page[way])
  return cultures && ways.length > 1 ? `${page.name} (${cultures.join(', ')})` : page.name
}

/**
 * What publishing a workspace does, in a line: "7 pages go live · About us comes down · 2 images,
 * 1 content type". Pure.
 *
 * @param {{ pages?: object[], pending?: object[] }} plan
 * @param {Array<{ path: string }>} [files]
 */
export function publishLine(plan, files = []) {
  const pages = plan?.pages ?? []
  const pending = plan?.pending ?? []
  const going = (which) => pages.filter((p) => p[which])
  const said = (which, one, many) => {
    const names = going(which).map((p) => namedIn(p, which))
    return names.length > 0 ? `${shortNames(names)} ${names.length === 1 ? one : many}` : ''
  }
  const live = going('publish')
  const items = live.filter((p) => p.kind === 'element').length
  const media = pages.filter((p) => p.kind === 'media')
  const goes = [
    live.length > items ? count(live.length - items, 'page') : '',
    items > 0 ? count(items, 'Library item') : '',
  ]
    .filter(Boolean)
    .join(', ')
  return [
    goes ? `${goes} ${live.length === 1 ? 'goes' : 'go'} live` : '',
    said('unpublish', 'comes down', 'come down'),
    said('stays', 'stays down', 'stay down'),
    said('scheduled', 'waits for its own time', 'wait for their own times'),
    alsoWords({
      images: media.filter((p) => p.image).length,
      files: media.filter((p) => !p.image).length,
      moved: pending.filter((p) => p.kind === 'move' || p.kind === 'sort').length,
      deleted: pending.filter((p) => p.kind === 'trash' || p.kind === 'delete').length,
      paths: files.map((f) => f.path),
    }),
  ]
    .filter(Boolean)
    .join(' · ')
}

/** The first two names of several, and how many more. Pure. */
export function shortNames(names) {
  if (names.length <= 3) return names.join(', ')
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`
}

const IN_WORKSPACE = 'Crombolo.Condition.InWorkspace'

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
          label: COVERED_SAVE_WORDS.save,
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
