/**
 * Story 716: what a covered page's bottom bar in Main decides (`covered-save.js`), with nothing
 * of the page itself. *Save* and *Save and preview* hold *Save as new workspace* and *Save into
 * workspace*; an administrator's main click keeps the draft in Main, anyone else's opens the
 * menu. *Publish without approval* takes the place of *Save and publish* for those who may use
 * it, and nobody else sees a publish button. Where Main takes changes only by a merge, Save is
 * the menu for everyone and the publish button is story 703's.
 */

export const COVERED_SAVE_CONDITION = 'Crombolo.Condition.Document.CoveredSave'
const ACTION = 'Crombolo.WorkspaceAction.Document'

/** Umbraco's own, which the bar's buttons take the place of. */
export const UMBRACO = {
  save: 'Umb.WorkspaceAction.Document.Save',
  preview: 'Umb.WorkspaceAction.Document.SaveAndPreview',
  publish: 'Umb.WorkspaceAction.Document.SaveAndPublish',
}

export const COVERED_SAVE_ACTIONS = {
  save: { split: `${ACTION}.CoveredSave`, menu: `${ACTION}.CoveredSaveMenu` },
  preview: { split: `${ACTION}.CoveredPreview`, menu: `${ACTION}.CoveredPreviewMenu` },
  publish: `${ACTION}.PublishWithoutApproval`,
}

export const COVERED_SAVE_WORDS = {
  save: 'Save',
  preview: 'Save and preview',
  asNew: 'Save as new workspace',
  into: 'Save into workspace',
  publish: 'Publish without approval',
  schedule: 'Schedule publish',
  descendants: 'Publish with descendants',
  unpublish: 'Unpublish',
  newTitle: 'New workspace',
  name: 'Name',
  reason: 'Reason',
  cancel: 'Cancel',
  confirm: 'Save',
  yours: 'Yours',
  changes: (n) => `${n} change${n === 1 ? '' : 's'}`,
  already: (workspace) => `${workspace} already changes this page.`,
  openThere: 'Open it there',
}

/** What the server says of a page that nothing covers, and of one not yet asked. */
export const UNCOVERED = Object.freeze({
  covered: false,
  saveInMain: false,
  publish: 'keep',
  workspaces: [],
})

/**
 * Whether the bar shows what `match` names, for the page's answer: `split` (Save with a plain
 * click, an administrator's), `menu` (Save that only opens its menu), `publish` (*Publish
 * without approval*), `umbraco-publish` (Umbraco's own *Save and publish*, kept unless the page is
 * covered and no publish is this person's) and `into` (*Save into workspace*, where there is
 * a workspace to offer). Pure.
 */
export function shown(answer, match) {
  const a = answer ?? UNCOVERED
  switch (match) {
    case 'split':
      return a.covered === true && a.saveInMain === true
    case 'menu':
      return a.covered === true && a.saveInMain !== true
    case 'publish':
      return a.covered === true && (a.publish === 'skip' || a.publish === 'reason')
    case 'umbraco-publish':
      return a.covered !== true || a.publish === 'keep'
    case 'into':
      return a.covered === true && (a.workspaces ?? []).length > 0
    default:
      return false
  }
}

/**
 * What the server is asked about a page: by its key, or one being made by its parent and type. Pure.
 * @param {{ isNew?: boolean, unique?: string | null, parent?: string | null, type?: string | null, name?: string | null }} page
 */
export function askedOf({ isNew, unique, parent, type, name }) {
  if (isNew === false) return unique ? { page: unique } : undefined
  if (isNew !== true || !type) return undefined
  return { parent: parent ?? '', type, name: name ?? '' }
}

/** The workspaces *Save into workspace* lists: whose each is, and how many changes it holds. Pure. */
export const workspaceRows = (workspaces) =>
  (workspaces ?? []).map((w) => ({
    key: w.key,
    name: w.name,
    line: `${w.mine ? COVERED_SAVE_WORDS.yours : w.owner} · ${COVERED_SAVE_WORDS.changes(w.changes ?? 0)}`,
    changesThis: w.changesThis === true,
  }))

/**
 * *Save as new workspace*: the workspace opened under the name given, the save made there and
 * the tab switched to it. A save that was not taken (cancelled, refused, failed) discards the
 * workspace, and the page keeps what was typed. Answers `moved` or `nothing`.
 */
export async function saveAsNew({ name, open, inWorkspace, discard, moveTo }) {
  const opened = await open(name)
  const done = await inWorkspace(opened.key)
  if (!done.saved) {
    await discard(opened.key).catch(() => {})
    return 'nothing'
  }
  await moveTo(opened.key)
  return 'moved'
}

/**
 * *Save into workspace*: the save made in the one chosen, said to come from Main, and the tab
 * switched there. Where it was not taken the page keeps what was typed. Answers `moved` or
 * `nothing`.
 */
export async function saveInto({ key, inWorkspace, moveTo }) {
  const done = await inWorkspace(key)
  if (!done.saved) return 'nothing'
  await moveTo(key)
  return 'moved'
}

/** The headers *Publish without approval* sends: the skip, with an administrator's reason. Pure. */
export const withoutApprovalHeaders = (reason) => ({
  'Crombolo-Without-Approval': 'true',
  ...(reason ? { 'Crombolo-Without-Approval-Reason': encodeURIComponent(reason) } : {}),
})

/** The address's query naming the workspace a new tab opens in (`workspaces.js`). */
export const OPEN_IN_PARAM = 'crombolo-open-in'
export const OPEN_IN_NAME_PARAM = 'crombolo-open-in-name'

/** The address that opens a page in another workspace, in a tab of its own. Pure. */
export function openThereAddress(base, page, workspace) {
  const to = new URL(`section/content/workspace/document/edit/${page}`, base)
  to.searchParams.set(OPEN_IN_PARAM, workspace.key)
  to.searchParams.set(OPEN_IN_NAME_PARAM, workspace.name)
  return to.toString()
}

/**
 * The workspace an address asks a new tab to open in, `{ key, name }`, and the address without
 * it; undefined where it asks none. Pure.
 */
export function openedIn(href) {
  const at = new URL(href)
  const key = at.searchParams.get(OPEN_IN_PARAM)
  if (!key) return undefined
  const name = at.searchParams.get(OPEN_IN_NAME_PARAM) ?? ''
  at.searchParams.delete(OPEN_IN_PARAM)
  at.searchParams.delete(OPEN_IN_NAME_PARAM)
  return { workspace: { key, name }, href: at.toString() }
}

const inDocument = { alias: 'Umb.Condition.WorkspaceAlias', match: 'Umb.Workspace.Document' }
const notTrashed = { alias: 'Umb.Condition.EntityIsNotTrashed' }
const notNew = { alias: 'Umb.Condition.WorkspaceEntityIsNew', match: false }
const mayDocument = (...allOf) => ({ alias: 'Umb.Condition.UserPermission.Document', allOf })
const when = (match) => ({ alias: COVERED_SAVE_CONDITION, match })

/**
 * The manifests of the bar, given its condition's, actions' and element's classes. Each button
 * overwrites Umbraco's while its condition holds, as story 703's *Publish to Main* does. Pure.
 */
export function coveredSaveManifests(apis) {
  const W = COVERED_SAVE_WORDS
  const A = COVERED_SAVE_ACTIONS
  const button = (alias, overwrites, weight, label, look, mode, match, api, more = {}) => ({
    type: 'workspaceAction',
    kind: 'default',
    alias,
    name: `Crombolo ${label} (${mode})`,
    overwrites: [overwrites],
    weight,
    api,
    element: apis.element,
    meta: { label, ...look, mode, inner: overwrites, ...more },
    conditions: [inDocument, notTrashed, when(match)],
  })
  const item = (alias, label, forWorkspaceActions, weight, meta, conditions = []) => ({
    type: 'workspaceActionMenuItem',
    kind: 'default',
    alias,
    name: `Crombolo ${label}`,
    weight,
    api: apis.item,
    forWorkspaceActions,
    meta: { label, ...meta },
    conditions,
  })
  const saves = [A.save.split, A.save.menu]
  const previews = [A.preview.split, A.preview.menu]
  const saveLook = { look: 'secondary', color: 'positive' }
  return [
    {
      type: 'condition',
      alias: COVERED_SAVE_CONDITION,
      name: 'Crombolo Covered Save Condition',
      api: apis.condition,
    },
    button(A.save.split, UMBRACO.save, 80, W.save, saveLook, 'split', 'split', apis.save),
    button(A.save.menu, UMBRACO.save, 80, W.save, saveLook, 'menu', 'menu', apis.save),
    button(A.preview.split, UMBRACO.preview, 78, W.preview, {}, 'split', 'split', apis.save),
    button(A.preview.menu, UMBRACO.preview, 78, W.preview, {}, 'menu', 'menu', apis.save),
    button(
      A.publish,
      UMBRACO.publish,
      70,
      W.publish,
      { look: 'outline', color: 'danger' },
      'split',
      'publish',
      apis.publish,
    ),
    item(`${A.save.split}.New`, W.asNew, saves, 20, { does: 'new' }),
    item(`${A.save.split}.Into`, W.into, saves, 10, { does: 'into' }, [when('into')]),
    item(`${A.preview.split}.New`, W.asNew, previews, 20, { does: 'new', preview: true }),
    item(`${A.preview.split}.Into`, W.into, previews, 10, { does: 'into', preview: true }, [
      when('into'),
    ]),
    item(`${A.publish}.Schedule`, W.schedule, A.publish, 30, { does: 'schedule' }, [
      mayDocument('Umb.Document.Update', 'Umb.Document.Publish'),
      notTrashed,
      notNew,
    ]),
    item(`${A.publish}.Descendants`, W.descendants, A.publish, 20, { does: 'descendants' }, [
      mayDocument('Umb.Document.Update', 'Umb.Document.Publish'),
      notTrashed,
      notNew,
    ]),
    item(`${A.publish}.Unpublish`, W.unpublish, A.publish, 10, { does: 'unpublish' }, [
      mayDocument('Umb.Document.Unpublish'),
      notTrashed,
      notNew,
    ]),
  ]
}
