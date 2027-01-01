/**
 * Story 1114: what a workspace can hold is read only in Main, on Umbraco's own screens: which
 * screens, which buttons show in a workspace alone or nowhere, and the bars that hold *Edit in
 * workspace* in their place (`main-read-only.js`). docs/workspaces.md, "Main in the back office".
 */

export const IN_WORKSPACE = 'Crombolo.Condition.InWorkspace'

/** The rule on a screen's `readOnlyGuard` while the tab is in Main. */
export const MAIN_READ_ONLY_RULE = 'CROMBOLO_MAIN_READ_ONLY'

export const EDIT_WORDS = {
  edit: 'Edit in workspace',
  create: 'New workspace',
  choose: 'Choose a workspace',
  existing: 'Existing workspace',
}

const umbSave = (name) => `Umb.WorkspaceAction.${name}.Save`
const ownSave = (name) => `Crombolo.WorkspaceAction.${name}.Save`

const mayDocument = {
  alias: 'Umb.Condition.UserPermission.Document',
  allOf: ['Umb.Document.Update'],
}
const mayElement = { alias: 'Umb.Condition.UserPermission.Element', allOf: ['Umb.Element.Update'] }
// Story 088: as `media-permissions.js` holds Umbraco's Save.
const mayMedia = {
  alias: 'Umb.Condition.UserPermission.Fallback',
  allOf: ['Crombolo.Media.Update'],
}
const typeCanSave = { alias: 'Crombolo.Condition.Type.CanSave' }
const notProduction = { alias: 'Umb.Condition.Server.IsProductionMode', match: false }

/**
 * Each kind of item with a screen of Umbraco's that a workspace holds: the `kind` the server lists
 * its workspaces by, its buttons that save, and the conditions of whoever may change one. Not a
 * member type, which no workspace holds (story 906), nor a language, kept in Main (story 946), nor
 * the dictionary (story 918).
 */
export const HELD_SCREENS = [
  {
    name: 'Document',
    kind: 'page',
    saves: [umbSave('Document'), 'Umb.WorkspaceAction.Document.SaveAndPreview'],
    may: [mayDocument],
  },
  { name: 'DocumentBlueprint', kind: 'library', saves: [umbSave('DocumentBlueprint')], may: [] },
  { name: 'Media', kind: 'media', saves: [umbSave('Media')], may: [mayMedia] },
  { name: 'Element', kind: 'library', saves: [umbSave('Element')], may: [mayElement] },
  ...['DocumentType', 'MediaType', 'DataType'].map((name) => ({
    name,
    kind: 'types',
    // The plugin's own takes the place of Umbraco's, which shows again wherever ours is hidden.
    saves: [ownSave(name), umbSave(name)],
    may: [typeCanSave],
  })),
  ...['Template', 'PartialView', 'Script', 'Stylesheet'].map((name) => ({
    name,
    kind: 'types',
    saves: [umbSave(name)],
    may: [notProduction],
  })),
]

export const HELD_WORKSPACES = HELD_SCREENS.map(({ name }) => `Umb.Workspace.${name}`)

/** What saves an item, shown in a workspace alone. */
export const SAVES = HELD_SCREENS.flatMap(({ saves }) => saves)

/** The ways to publish one page or Library item, shown nowhere: a workspace is published whole. */
export const PUBLISHES_ONE = ['Document', 'Element'].flatMap((name) => [
  `Umb.WorkspaceAction.${name}.SaveAndPublish`,
  `Umb.EntityAction.${name}.Publish`,
  `Umb.EntityBulkAction.${name}.Publish`,
])

/** The alias of *Edit in workspace* on one screen. Pure. */
export const editAction = (name) => `Crombolo.WorkspaceAction.${name}.EditInWorkspace`

/** The aliases of *Edit in workspace* on each screen. */
export const EDIT_ACTIONS = HELD_SCREENS.map(({ name }) => editAction(name))

/** The bars' one button in Main, given its element's and action's classes. Pure. */
export const editInWorkspaceManifests = ({ element, api }) =>
  HELD_SCREENS.map(({ name, kind, may }) => ({
    type: 'workspaceAction',
    alias: editAction(name),
    name: `Crombolo ${name} Edit In Workspace`,
    weight: 70,
    element,
    api,
    meta: { label: EDIT_WORDS.edit, kind },
    conditions: [
      { alias: 'Umb.Condition.WorkspaceAlias', match: `Umb.Workspace.${name}` },
      { alias: 'Umb.Condition.EntityIsNotTrashed' },
      { alias: IN_WORKSPACE, match: false },
      ...may,
    ],
  }))

/**
 * What the server is asked for the workspaces to offer: a page by its key, or one being made by
 * its parent and type; anything else by its kind and the name its tree knows it by. Pure.
 *
 * @param {{ kind: string, isNew?: boolean, unique?: string | null, parent?: string | null, type?: string | null, name?: string }} item
 */
export function askedFor({ kind, isNew, unique, parent, type, name }) {
  if (kind !== 'page') return { kind, item: !isNew && unique ? String(unique) : '' }
  if (!isNew && unique) return { page: unique }
  return type ? { parent: parent ?? '', type, name: name ?? '' } : { kind: 'library', item: '' }
}

/** The name a new workspace is asked for under: the item's, or *New workspace* for one without. Pure. */
export const newName = (named) => {
  const name = String(named ?? '').trim()
  return name ? name.slice(0, 255) : EDIT_WORDS.create
}

/**
 * *New workspace*: one opened under a free name and the tab taken there; discarded again where the
 * tab stayed. Answers whether the tab moved.
 */
export async function editInNew({ named, open, switchTo, discard }) {
  const opened = await open(newName(named), { free: true })
  try {
    await switchTo(opened.key)
  } catch (error) {
    await discard(opened.key).catch(() => {})
    throw error
  }
  return opened
}
