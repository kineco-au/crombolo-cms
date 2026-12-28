/**
 * Story 716: what a covered page's bottom bar in Main decides (`covered-save.js`), with nothing
 * of the page itself. *Save* and *Save and preview* hold *Save as new workspace* and *Save into
 * workspace*; an administrator's main click keeps the draft in Main, anyone else's opens the
 * menu. *Publish without approval* takes the place of *Save and publish* for those who may use
 * it, and nobody else sees a publish button. Where Main takes changes only from a workspace, Save is
 * the menu for everyone and the publish button is story 703's. Story 777: where nothing covers it
 * and Main can be changed, Umbraco's own *Save* and *Save and preview* hold the two choices.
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

/** Story 777: what the choices added to Umbraco's own two buttons are named by. */
export const OFFERED_SAVE_ACTIONS = {
  save: `${ACTION}.OfferedSave`,
  preview: `${ACTION}.OfferedPreview`,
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
  without: 'Save without approval',
  yours: 'Yours',
  changes: (n) => `${n} change${n === 1 ? '' : 's'}`,
  already: (workspace, what = 'page') => `${workspace} already changes this ${what}.`,
  openThere: 'Open it there',
  more: (label) => `More: ${label}`,
}

/** What the server says of a page that nothing covers, and of one not yet asked. */
export const UNCOVERED = Object.freeze({
  covered: false,
  saveInMain: false,
  withoutApproval: false,
  publish: 'keep',
  offered: false,
  into: false,
})

/**
 * Whether the bar shows what `match` names, for the page's answer: `split` (Save with a plain
 * click, an administrator's), `menu` (Save that only opens its menu), `publish` (*Publish
 * without approval*), `umbraco-publish` (Umbraco's own *Save and publish*, kept unless the page is
 * covered and no publish is this person's), `publish-alone` (story 993, *Publish* for somebody who
 * may not save, unless no publish is theirs), `into` (*Save into workspace*, where there is
 * a workspace to offer), story 777, `offered` (*Save as new workspace* beside Umbraco's own click,
 * on an item nothing covers) and, story 720, `without` (*Save without approval*, an administrator's
 * on an item of a kind that has no draft). Pure.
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
    case 'publish-alone':
      return a.covered !== true || a.publish !== 'none'
    case 'into':
      return (a.covered === true || a.offered === true) && a.into === true
    case 'offered':
      return a.covered !== true && a.offered === true
    case 'without':
      return a.covered === true && a.withoutApproval === true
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

/** The address that opens the item at `address` in another workspace, in a tab of its own. Pure. */
export function openThereAddress(address, workspace) {
  const to = new URL(address)
  to.searchParams.set(OPEN_IN_PARAM, workspace.key)
  to.searchParams.set(OPEN_IN_NAME_PARAM, workspace.name)
  return to.toString()
}

/** A page's address in the back office at `base`. Pure. */
export const pageAddress = (base, page) =>
  new URL(`section/content/workspace/document/edit/${page}`, base).toString()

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
  const O = OFFERED_SAVE_ACTIONS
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
    conditions: [
      inDocument,
      notTrashed,
      ...(match === 'publish' ? [mayDocument('Umb.Document.Update', 'Umb.Document.Publish')] : []),
      when(match),
    ],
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
    item(`${O.save}.New`, W.asNew, UMBRACO.save, 20, { does: 'new' }, [when('offered')]),
    item(`${O.save}.Into`, W.into, UMBRACO.save, 10, { does: 'into' }, [when('into')]),
    // Umbraco's preview button takes its first item, by weight, as its click: these stay below it.
    item(`${O.preview}.New`, W.asNew, UMBRACO.preview, 20, { does: 'new', preview: true }, [
      when('offered'),
    ]),
    item(`${O.preview}.Into`, W.into, UMBRACO.preview, 10, { does: 'into', preview: true }, [
      when('into'),
    ]),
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

/** Story 720: the condition of the bar of an item of a kind (story 684) open in Main. */
export const COVERED_KIND_CONDITION = 'Crombolo.Condition.CoveredKindSave'

const TYPE_SAVE = (name) => `Crombolo.WorkspaceAction.${name}.Save`
const UMB_SAVE = (name) => `Umb.WorkspaceAction.${name}.Save`

/**
 * Story 720: the workspaces whose Save says where it saves, by the kind a workflow names:
 * Umbraco's Save, or the plugin's own where it took Umbraco's place (story 501), run as the
 * plain Save; a Library item's Save and publish too.
 */
export const KIND_BARS = [
  {
    kind: 'media',
    name: 'Media',
    workspace: 'Umb.Workspace.Media',
    inner: UMB_SAVE('Media'),
    // Story 088: as `media-permissions.js` holds Umbraco's Save.
    may: [{ alias: 'Umb.Condition.UserPermission.Fallback', allOf: ['Crombolo.Media.Update'] }],
  },
  {
    kind: 'library',
    name: 'Element',
    workspace: 'Umb.Workspace.Element',
    inner: UMB_SAVE('Element'),
    publish: 'Umb.WorkspaceAction.Element.SaveAndPublish',
  },
  // Not a member type: no workspace holds one (story 906).
  ...['DocumentType', 'MediaType', 'DataType'].map((name) => ({
    kind: 'types',
    name,
    workspace: `Umb.Workspace.${name}`,
    inner: TYPE_SAVE(name),
    also: UMB_SAVE(name),
  })),
  ...['Template', 'PartialView', 'Script', 'Stylesheet'].map((name) => ({
    kind: 'types',
    name,
    workspace: `Umb.Workspace.${name}`,
    inner: UMB_SAVE(name),
  })),
]

/** The aliases of one bar's buttons. Pure. */
export const kindActions = (bar) => {
  const at = `Crombolo.WorkspaceAction.${bar.name}.Covered`
  return {
    split: `${at}Save`,
    menu: `${at}SaveMenu`,
    publish: `${at}Publish`,
    offered: `Crombolo.WorkspaceAction.${bar.name}.OfferedSave`,
  }
}

/**
 * Story 720: the file a workspace keeps each settings screen's values in (story 544), which names
 * the setting as an item, so a workspace already changing it is refused.
 */
export const SETTINGS_FILES = {
  seo: 'settings/seo.jsonl',
  mediaAccess: 'settings/media-access.jsonl',
  synonyms: 'settings/synonyms.jsonl',
}

/** What the server is asked about an item of a kind: the kind, and the item by its tree's name. Pure. */
export const askedOfKind = (kind, unique) => ({ kind, item: unique ? String(unique) : '' })

/**
 * Story 720: the manifests of the bars of items of a kind, given the classes `coveredSaveManifests`
 * takes and the condition `kindCondition`. *Save* holds the two saves and, for an administrator
 * on an item with no draft, *Save without approval*; on a Library item an administrator keeps a
 * plain Save, and *Publish without approval* takes Save and publish's place. Story 777: the Save of
 * one nothing covers holds the two saves. Pure.
 */
export function coveredKindManifests(apis) {
  const W = COVERED_SAVE_WORDS
  const out = [
    {
      type: 'condition',
      alias: COVERED_KIND_CONDITION,
      name: 'Crombolo Covered Kind Save Condition',
      api: apis.kindCondition,
    },
  ]
  for (const bar of KIND_BARS) {
    const A = kindActions(bar)
    const on = { alias: 'Umb.Condition.WorkspaceAlias', match: bar.workspace }
    const when = (match) => ({ alias: COVERED_KIND_CONDITION, match, kind: bar.kind })
    const overwrites = [bar.inner, ...(bar.also ? [bar.also] : [])]
    const button = (alias, label, look, mode, match, api, inner, over, weight) => ({
      type: 'workspaceAction',
      kind: 'default',
      alias,
      name: `Crombolo ${bar.name} ${label} (${mode})`,
      overwrites: over,
      weight,
      api,
      element: apis.element,
      meta: { label, ...look, mode, inner, kind: bar.kind },
      conditions: [on, notTrashed, ...(bar.may ?? []), when(match)],
    })
    const item = (alias, label, forWorkspaceActions, weight, meta, conditions = []) => ({
      type: 'workspaceActionMenuItem',
      kind: 'default',
      alias,
      name: `Crombolo ${bar.name} ${label}`,
      weight,
      api: apis.item,
      forWorkspaceActions,
      meta: { label, kind: bar.kind, ...meta },
      conditions,
    })
    const saveLook = { look: 'secondary', color: 'positive' }
    const saves = [A.split, A.menu]
    out.push(
      button(A.split, W.save, saveLook, 'split', 'split', apis.save, bar.inner, overwrites, 90),
      button(A.menu, W.save, saveLook, 'menu', 'menu', apis.save, bar.inner, overwrites, 90),
      item(`${A.split}.New`, W.asNew, saves, 30, { does: 'new', inner: bar.inner }),
      item(`${A.split}.Into`, W.into, saves, 20, { does: 'into', inner: bar.inner }, [
        when('into'),
      ]),
      item(`${A.offered}.New`, W.asNew, overwrites, 30, { does: 'new', inner: bar.inner }, [
        when('offered'),
      ]),
      item(`${A.offered}.Into`, W.into, overwrites, 20, { does: 'into', inner: bar.inner }, [
        when('into'),
      ]),
      item(`${A.split}.Without`, W.without, saves, 10, { does: 'without', inner: bar.inner }, [
        when('without'),
      ]),
    )
    if (bar.publish)
      out.push(
        button(
          A.publish,
          W.publish,
          { look: 'outline', color: 'danger' },
          'split',
          'publish',
          apis.publish,
          bar.publish,
          [bar.publish],
          70,
        ),
        item(`${A.publish}.Schedule`, W.schedule, A.publish, 20, { does: 'schedule' }, [notNew]),
        item(`${A.publish}.Unpublish`, W.unpublish, A.publish, 10, { does: 'unpublish' }, [notNew]),
      )
  }
  return out
}
