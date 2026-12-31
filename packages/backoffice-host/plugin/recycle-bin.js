/**
 * Story 1154: the recycle bin of Content, Media and the Library as a list, in place of the client's
 * own tree and screens. docs/workspaces.md, "The recycle bin in the back office".
 */
import { BINS, BIN_WORDS as WORDS } from './recycle-bin-list-model.js'

export const IN_BIN = 'Crombolo.Condition.InBin'

const NOT_TRASHED = 'Umb.Condition.EntityIsNotTrashed'
const ON_SCREEN = 'Umb.Condition.WorkspaceAlias'

const itemTypes = ({ entityType, kind }) =>
  kind === 'library' ? [entityType, `${entityType}-folder`] : [entityType]
const screens = ({ name, kind }) =>
  (kind === 'library' ? [name, `${name}Folder`] : [name]).map((one) => `Umb.Workspace.${one}`)

/** The client's own that ours take the place of. */
export const REPLACED = BINS.flatMap(({ name, kind }) => [
  `Umb.MenuItem.${name}.RecycleBin`,
  `Umb.Context.${name}RecycleBin.Menu.Structure`,
  `Umb.Workspace.${name}.RecycleBin.Root`,
  `Umb.EntityAction.${name}.RecycleBin.Restore`,
  `Umb.EntityAction.${name}.RecycleBin.Empty`,
  `Umb.EntityAction.${name}.Delete`,
  `Umb.EntityAction.${name}RecycleBin.Tree.ReloadChildrenOf`,
  ...(kind === 'library'
    ? [
        'Umb.EntityAction.ElementFolder.RecycleBin.Restore',
        'Umb.EntityAction.ElementFolder.Delete',
        'Umb.WorkspaceView.ElementRecycleBin.Folder',
      ]
    : []),
])

/** What says where an item is, by a tree that no longer holds what is in the bin. */
export const BREADCRUMBS = BINS.flatMap(screens).map(
  (screen) => `${screen.replace('Umb.Workspace.', 'Umb.WorkspaceFooterApp.')}.Breadcrumb`,
)

const ACTIONS = [
  {
    does: 'restore',
    label: WORDS.restore,
    icon: 'icon-undo',
    look: 'primary',
    color: 'positive',
    weight: 60,
  },
  {
    does: 'delete',
    label: WORDS.delete,
    icon: 'icon-trash-empty',
    look: 'secondary',
    color: 'danger',
    weight: 70,
  },
]

const capital = (word) => `${word[0].toUpperCase()}${word.slice(1)}`

/**
 * What is registered in their place. Pure.
 *
 * @param {{ bar: unknown, menu: unknown }} apis the classes of the buttons in an item's bar and menu
 */
export const binManifests = ({ bar, menu }) => [
  {
    type: 'condition',
    alias: IN_BIN,
    name: 'Crombolo In Recycle Bin',
    api: () => import('./recycle-bin-condition.js'),
  },
  {
    type: 'modal',
    alias: 'Crombolo.Modal.RestoreFromBin',
    name: 'Crombolo Restore From Recycle Bin Dialog',
    element: () => import('./restore-from-bin-modal.js'),
  },
  ...BINS.flatMap(({ name, entityType, menu: inMenu, conditions }) => [
    {
      type: 'menuItem',
      alias: `Crombolo.MenuItem.${name}.RecycleBin`,
      name: `Crombolo ${name} Recycle Bin Menu Item`,
      weight: 100,
      meta: {
        label: WORDS.title,
        icon: 'icon-trash',
        entityType: `${entityType}-recycle-bin-root`,
        menus: [inMenu],
      },
      conditions,
    },
    {
      type: 'workspace',
      alias: `Crombolo.Workspace.${name}.RecycleBin`,
      name: `Crombolo ${name} Recycle Bin`,
      element: () => import('./recycle-bin-list.js'),
      meta: { entityType: `${entityType}-recycle-bin-root` },
    },
  ]),
  ...ACTIONS.flatMap(({ does, label, icon, look, color, weight }) => [
    {
      type: 'workspaceAction',
      kind: 'default',
      alias: `Crombolo.WorkspaceAction.Bin.${capital(does)}`,
      name: `Crombolo Recycle Bin ${label} Button`,
      weight,
      api: bar,
      meta: { label, look, color, does },
      conditions: [
        { alias: ON_SCREEN, oneOf: BINS.flatMap(screens) },
        { alias: IN_BIN, may: does },
      ],
    },
    {
      type: 'entityAction',
      kind: 'default',
      alias: `Crombolo.EntityAction.Bin.${capital(does)}`,
      name: `Crombolo Recycle Bin ${label} Action`,
      forEntityTypes: BINS.flatMap(itemTypes),
      weight,
      api: menu,
      meta: { label, icon, does },
      conditions: [{ alias: IN_BIN, may: does }],
    },
  ]),
  {
    type: 'workspaceFooterApp',
    alias: 'Crombolo.WorkspaceFooterApp.BackToBin',
    name: 'Crombolo Back To Recycle Bin',
    elementName: 'crombolo-back-to-bin',
    conditions: [{ alias: ON_SCREEN, oneOf: BINS.flatMap(screens) }, { alias: IN_BIN }],
  },
  {
    type: 'workspaceView',
    alias: 'Crombolo.WorkspaceView.ElementFolder.InBin',
    name: 'Crombolo Library Folder In Recycle Bin',
    element: () => import('./recycle-bin-folder.js'),
    meta: { label: WORDS.with, pathname: 'collection', icon: 'icon-folder' },
    conditions: [
      { alias: ON_SCREEN, match: 'Umb.Workspace.ElementFolder' },
      { alias: 'Umb.Condition.EntityIsTrashed' },
    ],
  },
]

export const onInit = async (_host, extensionRegistry) => {
  for (const alias of REPLACED) extensionRegistry.exclude(alias)
  for (const alias of BREADCRUMBS) extensionRegistry.appendCondition(alias, { alias: NOT_TRASHED })
  // Whoever has no workspaces is told what is in the bin too.
  await import('./screen-banner.js')
  const { CromboloBinWorkspaceAction, CromboloBinEntityAction } = await import(
    './recycle-bin-buttons.js'
  )
  extensionRegistry.registerMany(
    binManifests({ bar: CromboloBinWorkspaceAction, menu: CromboloBinEntityAction }),
  )
}
