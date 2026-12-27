/**
 * Story 581: media that varies by language, in the back office. Umbraco's own media parts,
 * each registered again extended with the language chosen under Site: the tree, grid and table,
 * an item's workspace and its file, the media picker on a page, and a media type's settings.
 * Story 923: and the compositions a type is offered, which go by its languages too.
 */
const WORKSPACE = { alias: 'Umb.Condition.WorkspaceAlias', match: 'Umb.Workspace.Media' }

/** Who may edit which language, as pages and Library items already have it. */
export const MEDIA_LANGUAGE_ACCESS = {
  type: 'workspaceContext',
  kind: 'contentLanguageAccess',
  alias: 'Crombolo.WorkspaceContext.MediaLanguageAccess',
  name: 'Crombolo Media Language Access',
  conditions: [WORKSPACE],
}

export const MEDIA_WRITABLE_CONDITION = {
  type: 'condition',
  alias: 'Crombolo.Condition.Media.Writable',
  name: 'Crombolo Media Writable In Its Language',
  api: () => import('./media-language-workspace.js'),
}

const list = () => import('./media-language-list.js')

/** What takes the place of each of Umbraco's: `element` or `api`, given the class it extends. */
export const EXTENDED = [
  {
    alias: 'Umb.TreeItem.Media',
    part: 'element',
    tag: 'crombolo-media-tree-item',
    extend: async () => (await list()).languageTreeItem,
  },
  {
    alias: 'Umb.EntityCollectionItemCard.Media',
    part: 'element',
    tag: 'crombolo-media-card',
    extend: async () => (await list()).languageCard,
  },
  {
    alias: 'Umb.Repository.MediaCollection',
    part: 'api',
    extend: async () => (await list()).languageListRepository,
  },
  {
    alias: 'Umb.Repository.Media.SortChildrenOf',
    part: 'api',
    extend: async () => (await list()).languageSortRepository,
  },
  {
    alias: 'Umb.Collection.Media',
    part: 'api',
    extend: async () => (await list()).languageList,
  },
  {
    alias: 'Umb.Workspace.Media',
    part: 'api',
    extend: async () => (await import('./media-language-workspace.js')).languageWorkspace,
  },
  {
    alias: 'Umb.PropertyEditorUi.UploadField',
    part: 'element',
    tag: 'crombolo-upload-field',
    extend: async () => (await import('./media-language-file.js')).languageFile,
    meta: { supportsReadOnly: true },
  },
  {
    alias: 'Umb.PropertyEditorUi.MediaPicker',
    part: 'element',
    tag: 'crombolo-media-picker',
    extend: async () => (await import('./media-language-picker.js')).languageMediaPicker,
  },
  {
    alias: 'Umb.PropertyEditorUi.MediaPicker.Single',
    part: 'element',
    tag: 'crombolo-single-media-picker',
    extend: async () => (await import('./media-language-picker.js')).languageMediaPicker,
  },
  {
    alias: 'Umb.Repository.MediaType.Detail',
    part: 'api',
    extend: async () => (await import('./media-language-type.js')).languageTypeRepository,
  },
  {
    alias: 'Umb.WorkspaceView.MediaType.Settings',
    part: 'element',
    tag: 'crombolo-media-type-settings',
    extend: async () => (await import('./media-language-type.js')).languageTypeSettings,
  },
  {
    alias: 'Umb.Repository.MediaType.Composition',
    part: 'api',
    extend: async () => (await import('./type-compositions.js')).mediaTypeCompositions,
  },
  {
    alias: 'Umb.Repository.DocumentType.Composition',
    part: 'api',
    extend: async () => (await import('./type-compositions.js')).typeCompositions,
  },
]

/**
 * A manifest whose `part` is the class it had, extended.
 *
 * @param {any} manifest
 * @param {{ part: string, tag?: string, extend: () => Promise<any>, meta?: object }} how
 */
export function extended(manifest, { part, tag, extend, meta }) {
  let made
  const make = async () => {
    const [module, extension] = await Promise.all([manifest[part](), extend()])
    const Extended = extension(module[part] ?? module.default)
    if (tag) customElements.define(tag, Extended)
    return { [part]: Extended }
  }
  return {
    ...manifest,
    ...(meta ? { meta: { ...manifest.meta, ...meta } } : {}),
    [part]: () => {
      made ??= make()
      return made
    },
  }
}

export const onInit = (_host, extensionRegistry) => {
  for (const extension of EXTENDED) {
    const manifest = extensionRegistry.getByAlias(extension.alias)
    if (!manifest) continue
    extensionRegistry.unregister(extension.alias)
    extensionRegistry.register(extended(manifest, extension))
  }
  extensionRegistry.register(MEDIA_LANGUAGE_ACCESS)
  extensionRegistry.register(MEDIA_WRITABLE_CONDITION)
  extensionRegistry.appendCondition('Umb.WorkspaceAction.Media.Save', {
    alias: MEDIA_WRITABLE_CONDITION.alias,
  })
}
