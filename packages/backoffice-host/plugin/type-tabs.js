/**
 * A type's Content and Template tabs and its one Save (story 501): Content shows the
 * design editor or, with Design | Source, the type's file. A type
 * that cannot be changed here opens read-only: its file is locked, the person lacks
 * Code, or it is kept in a workspace until 505.
 */
export const READ_ONLY_RULE = 'CROMBOLO_TYPE_READ_ONLY'

const ON_TYPES = { alias: 'Umb.Condition.WorkspaceAlias', match: 'Umb.Workspace.DocumentType' }

/** Whether a type, as `/types/<key>/files` answers, opens read-only. */
export const opensReadOnly = (files) => Boolean(files) && files.editable?.type === false

/**
 * Story 1114: a type's files as Main shows them, read only, `may` keeping what a workspace would
 * let the person change. A member type is in no workspace, so it is changed in Main.
 */
export const filesInMain = (files, of, inWorkspace) =>
  !files || inWorkspace || of === 'member'
    ? files
    : { ...files, may: files.editable, editable: { type: false, template: false, source: false } }

/** Whether there is anything the person may write: the type, its template or its file. */
export const maySave = (files) => {
  const may = files?.may ?? files?.editable
  return !files || Boolean(may?.type || may?.template || may?.source)
}

/** Whether the type has a Template tab: a page or block type, not a composition. */
export const hasTemplateTab = (files) => Boolean(files) && 'template' in files

/** Whether the type has a Source tab: it is defined in a file. */
export const hasSourceTab = (files) => Boolean(files?.source)

/** What the Content tab shows: Source where it was chosen and the type has a file, else Design. */
export const contentShowing = (files, chosen) =>
  chosen === 'source' && hasSourceTab(files) ? 'source' : 'design'

/** The language Source is edited in. */
export const sourceLanguage = () => 'tsx'

/** A path under `components/` as the code editor names its file, or undefined outside it. */
export const editorPath = (shown) =>
  shown?.startsWith('components/') ? shown.slice('components'.length) : undefined

/** Whether the type has pages to preview: a page type with at least one. */
export const hasPages = (files) => Boolean(files?.pages?.length)

/** Where this browser remembers the page last previewed from a type. */
export const previewedKey = (typeKey) => `crombolo.typePreview.${typeKey}`

/** The page Preview opens: the one last previewed, while it is still the type's, else the one edited last. */
export const previewPage = (pages, last) => pages.find((page) => page.key === last) ?? pages[0]

/** What choosing a property writes into a template: its value. */
export const propertyRead = (alias) => `{model.value('${alias}')}`

/** The properties whose name, alias or kind holds what was typed in "Find…". */
export const propertiesFound = (properties, find) => {
  const wanted = find.trim().toLowerCase()
  return wanted
    ? properties.filter((property) =>
        [property.name, property.alias, property.kind].some((text) =>
          text.toLowerCase().includes(wanted),
        ),
      )
    : properties
}

const NOT_A_PROPERTY =
  /^Argument of type '"([^"]+)"' is not assignable to parameter of type '.*'\.?$/s

/**
 * TypeScript's complaint at a property the type has not got, said plainly:
 * "Blog Post has no property 'subtitle'." Anything else is left as it is.
 */
export const propertyMissing = (message, typeName) => {
  const alias = NOT_A_PROPERTY.exec(message.trim())?.[1]
  return alias && typeName ? `${typeName} has no property '${alias}'.` : undefined
}

/** Where a refusal points in the editor: its line, whole. */
export const refusalMarker = (problem, lineLength) =>
  problem?.line
    ? {
        startLineNumber: problem.line,
        startColumn: 1,
        endLineNumber: problem.line,
        endColumn: Math.max(lineLength, 1) + 1,
        message: problem.message,
      }
    : undefined

export const TYPE_FILES_CONTEXT = {
  type: 'workspaceContext',
  alias: 'Crombolo.WorkspaceContext.TypeFiles',
  name: 'Crombolo Type Files',
  api: () => import('./type-files-context.js'),
  conditions: [ON_TYPES],
}

export const TYPE_CAN_SAVE_CONDITION = {
  type: 'condition',
  alias: 'Crombolo.Condition.Type.CanSave',
  name: 'Crombolo Type Has Something To Save',
  api: () => import('./type-tab-conditions.js').then((m) => ({ api: m.CromboloTypeCanSave })),
}

export const TYPE_HAS_TEMPLATE_CONDITION = {
  type: 'condition',
  alias: 'Crombolo.Condition.Type.HasTemplate',
  name: 'Crombolo Type Has A Template Tab',
  api: () => import('./type-tab-conditions.js').then((m) => ({ api: m.CromboloTypeHasTemplate })),
}

export const TYPE_HAS_SOURCE_CONDITION = {
  type: 'condition',
  alias: 'Crombolo.Condition.Type.HasSource',
  name: 'Crombolo Type Has A Source Tab',
  api: () => import('./type-tab-conditions.js').then((m) => ({ api: m.CromboloTypeHasSource })),
}

export const TYPE_HAS_PAGES_CONDITION = {
  type: 'condition',
  alias: 'Crombolo.Condition.Type.HasPages',
  name: 'Crombolo Type Has Pages',
  api: () => import('./type-tab-conditions.js').then((m) => ({ api: m.CromboloTypeHasPages })),
}

export const TYPE_IS_FORM_CONDITION = {
  type: 'condition',
  alias: 'Crombolo.Condition.Type.IsForm',
  name: "Crombolo Type Is A Form's",
  api: () => import('./type-tab-conditions.js').then((m) => ({ api: m.CromboloTypeIsForm })),
}

export const TEMPLATE_VIEW = {
  type: 'workspaceView',
  alias: 'Crombolo.WorkspaceView.DocumentType.Template',
  name: 'Crombolo Type Template',
  element: () => import('./type-template-view.js'),
  weight: 900,
  meta: { label: 'Template', pathname: 'template', icon: 'icon-layout' },
  conditions: [ON_TYPES, { alias: TYPE_HAS_TEMPLATE_CONDITION.alias }],
}

const contentElement = () => import('./type-content-view.js')

/** A type's Content tab, in place of Umbraco's Design: its design editor, with Source beside it. */
export const contentView = ({ workspace, name, compositions }) => ({
  type: 'workspaceView',
  alias: `Crombolo.WorkspaceView.${name}.Content`,
  name: `Crombolo ${name} Content`,
  element: contentElement,
  weight: 1000,
  meta: {
    label: 'Content',
    pathname: 'design',
    icon: 'icon-document-dashed-line',
    compositionRepositoryAlias: compositions,
  },
  conditions: [{ alias: 'Umb.Condition.WorkspaceAlias', match: workspace }],
})

export const CONTENT_VIEW = contentView({
  workspace: ON_TYPES.match,
  name: 'DocumentType',
  compositions: 'Umb.Repository.DocumentType.Composition',
})

/** Umbraco's Design views, which the Content tabs take the place of. */
export const DESIGN_VIEWS = [
  'Umb.WorkspaceView.DocumentType.Design',
  'Umb.WorkspaceView.MediaType.Design',
  'Umb.WorkspaceView.MemberType.Design',
]

/** A data type's Source tab: the file it is defined in. */
export const SOURCE_VIEW = {
  type: 'workspaceView',
  alias: 'Crombolo.WorkspaceView.DocumentType.Source',
  name: 'Crombolo Type Source',
  element: () => import('./type-source-view.js'),
  weight: 300,
  meta: { label: 'Source', pathname: 'source', icon: 'icon-document' },
  conditions: [ON_TYPES, { alias: TYPE_HAS_SOURCE_CONDITION.alias }],
}

/** *Field settings*, over the type designer. */
export const FORM_FIELD_MODAL = {
  type: 'modal',
  alias: 'Crombolo.Modal.FormField',
  name: 'Crombolo Form Field Settings',
  element: () => import('./form-field-modal.js'),
}

/** Umbraco's Settings of a page, block or composition; a form's type has its own (story 747). */
const TYPE_SETTINGS_VIEW = 'Umb.WorkspaceView.DocumentType.Settings'

export const FORM_SETTINGS_VIEW = {
  type: 'workspaceView',
  alias: 'Crombolo.WorkspaceView.DocumentType.FormSettings',
  name: "Crombolo Form's Type Settings",
  element: () => import('./form-type-settings.js'),
  weight: 600,
  meta: { label: '#general_settings', pathname: 'settings', icon: 'icon-settings' },
  conditions: [ON_TYPES, { alias: TYPE_IS_FORM_CONDITION.alias }],
}

/** Umbraco's Save, which shows again wherever ours is hidden, unless it is hidden too. */
export const UMBRACO_TYPE_SAVE = 'Umb.WorkspaceAction.DocumentType.Save'

export const TYPE_SAVE = {
  type: 'workspaceAction',
  kind: 'default',
  alias: 'Crombolo.WorkspaceAction.DocumentType.Save',
  name: 'Crombolo Save Type',
  overwrites: [UMBRACO_TYPE_SAVE],
  api: () => import('./type-save.js'),
  weight: 90,
  meta: { label: '#buttons_save', look: 'primary', color: 'positive' },
  conditions: [ON_TYPES, { alias: TYPE_CAN_SAVE_CONDITION.alias }],
}

export const TYPE_PREVIEW = {
  type: 'workspaceAction',
  kind: 'default',
  alias: 'Crombolo.WorkspaceAction.DocumentType.Preview',
  name: 'Crombolo Preview Type',
  api: () => import('./type-preview.js'),
  weight: 80,
  meta: { label: 'Preview' },
  conditions: [ON_TYPES, { alias: TYPE_HAS_PAGES_CONDITION.alias }],
}

export const TYPE_PREVIEW_PAGES = {
  type: 'workspaceActionMenuItem',
  alias: 'Crombolo.WorkspaceActionMenuItem.DocumentType.PreviewPages',
  name: 'Crombolo Preview A Page Of The Type',
  forWorkspaceActions: TYPE_PREVIEW.alias,
  js: () => import('./type-preview-pages.js'),
  meta: { label: 'Pages' },
}

/** The other workspaces with a type's file and our Save: media and member types on their Content tab, data types on a Source tab. */
export const SOURCE_WORKSPACES = [
  {
    of: 'media',
    workspace: 'Umb.Workspace.MediaType',
    save: 'Umb.WorkspaceAction.MediaType.Save',
    name: 'MediaType',
    compositions: 'Umb.Repository.MediaType.Composition',
  },
  {
    of: 'member',
    workspace: 'Umb.Workspace.MemberType',
    save: 'Umb.WorkspaceAction.MemberType.Save',
    name: 'MemberType',
    compositions: 'Umb.Repository.MemberType.Composition',
  },
  {
    of: 'data',
    workspace: 'Umb.Workspace.DataType',
    save: 'Umb.WorkspaceAction.DataType.Save',
    name: 'DataType',
  },
]

const OF_ENTITY = { 'media-type': 'media', 'member-type': 'member', 'data-type': 'data' }

/** What a workspace's entity type is, as the types API asks for it: `document` unless another. */
export const definitionOf = (entityType) => OF_ENTITY[entityType] ?? 'document'

/**
 * The context, Content or Source tab and Save for one of `SOURCE_WORKSPACES`.
 * @param {{ workspace: string, save: string, name: string, compositions?: string }} workspace
 */
export const sourceManifests = ({ workspace, save, name, compositions }) => {
  const on = { alias: 'Umb.Condition.WorkspaceAlias', match: workspace }
  return [
    {
      ...TYPE_FILES_CONTEXT,
      alias: `Crombolo.WorkspaceContext.${name}Files`,
      name: `Crombolo ${name} Files`,
      conditions: [on],
    },
    compositions
      ? contentView({ workspace, name, compositions })
      : {
          ...SOURCE_VIEW,
          alias: `Crombolo.WorkspaceView.${name}.Source`,
          name: `Crombolo ${name} Source`,
          weight: 100,
          conditions: [on, { alias: TYPE_HAS_SOURCE_CONDITION.alias }],
        },
    {
      ...TYPE_SAVE,
      alias: `Crombolo.WorkspaceAction.${name}.Save`,
      name: `Crombolo Save ${name}`,
      overwrites: [save],
      conditions: [on],
    },
  ]
}

/** Umbraco's view of a type's allowed templates: a type has the one, on its Template tab. */
export const TEMPLATES_VIEW = 'Umb.WorkspaceView.DocumentType.Templates'

export function applyTypeTabs(extensionRegistry) {
  for (const manifest of [
    TYPE_FILES_CONTEXT,
    TYPE_CAN_SAVE_CONDITION,
    TYPE_HAS_TEMPLATE_CONDITION,
    TYPE_HAS_SOURCE_CONDITION,
    TYPE_HAS_PAGES_CONDITION,
    TYPE_IS_FORM_CONDITION,
    FORM_FIELD_MODAL,
    FORM_SETTINGS_VIEW,
    TEMPLATE_VIEW,
    CONTENT_VIEW,
    TYPE_SAVE,
    TYPE_PREVIEW,
    TYPE_PREVIEW_PAGES,
    ...SOURCE_WORKSPACES.flatMap(sourceManifests),
  ])
    extensionRegistry.register(manifest)
  extensionRegistry.exclude(TEMPLATES_VIEW)
  for (const alias of DESIGN_VIEWS) extensionRegistry.exclude(alias)
  extensionRegistry.appendCondition(UMBRACO_TYPE_SAVE, { alias: TYPE_CAN_SAVE_CONDITION.alias })
  extensionRegistry.appendCondition(TYPE_SETTINGS_VIEW, {
    alias: TYPE_IS_FORM_CONDITION.alias,
    match: false,
  })
}

const COMPONENTS = 'Crombolo.Section.Types'

/** Where a page's "Edit template" opens its type's template. */
export const templateHref = (typeKey) =>
  `section/content/structure/workspace/document-type/edit/${typeKey}/view/template`

/** A form's type has the settings a composition has: no root, no children, no Library. */
const KIND_SHOWN = {
  pages: 'page',
  blocks: 'block',
  compositions: 'composition',
  formTypes: 'composition',
}

/** What a type's Settings shows it as (story 526): page, block or composition, from its kind. */
export const settingsKind = (files) => KIND_SHOWN[files?.kind]

/**
 * The fork's seams: "Edit template" on a page's Info, for those who may change the
 * template, asked of nobody who may not open the types (story 1217), and the kind a type's
 * Settings shows it as.
 */
export const typeTemplateHooks = (mayOpenTypes) => ({
  async typeTemplateHref(typeKey) {
    if (!typeKey || !(await mayOpenTypes())) return undefined
    const { typeFiles } = await import('./types-client.js')
    const files = await typeFiles(typeKey)
    return files?.editable?.template ? templateHref(typeKey) : undefined
  },
  async typeKind(typeKey) {
    // Story 523: a new type, not yet saved, is the kind its address says.
    const { kindOfNewTypeHref } = await import('./type-tree-model.js')
    const chosen = kindOfNewTypeHref(window.location.pathname)
    if (chosen) return KIND_SHOWN[chosen]
    const { typeFiles } = await import('./types-client.js')
    return settingsKind(await typeFiles(typeKey))
  },
})

export const onInit = async (host, extensionRegistry) => {
  applyTypeTabs(extensionRegistry)
  const [{ umbCromboloHooks }, { UMB_CURRENT_USER_CONTEXT }] = await Promise.all([
    import('@umbraco-cms/backoffice/extension-registry'),
    import('@umbraco-cms/backoffice/current-user'),
  ])
  const person = new Promise((resolve) => {
    host.consumeContext(UMB_CURRENT_USER_CONTEXT, (context) => {
      host.observe(
        context?.currentUser,
        (user) => {
          if (user) resolve(user)
        },
        'cromboloTypeTemplates',
      )
    })
  })
  Object.assign(
    umbCromboloHooks,
    typeTemplateHooks(async () => (await person).allowedSections?.includes(COMPONENTS) === true),
  )
}
