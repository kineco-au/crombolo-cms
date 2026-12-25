/**
 * The page's own editor on its own, for *Edit* in the preview's Page tools (story 582): the back
 * office opened in a frame inside the panel, with none of the back office around it.
 * docs/backoffice-hosting.md, "The page's editor in the preview".
 */
import { PAGE_EDITOR_PATH } from './page-editor-model.js'

/** Whether this back office is the one in the panel. */
export const inPageTools = (on = globalThis.window) =>
  on !== undefined &&
  on.parent !== on &&
  on.location.pathname.includes(`/section/${PAGE_EDITOR_PATH}`)

const embedded = inPageTools()

export const PAGE_EDITOR_SECTION = {
  type: 'section',
  alias: 'Crombolo.Section.PageEditor',
  name: 'Crombolo Page Editor Section',
  element: () => import('./page-editor-screen.js'),
  weight: 0,
  meta: {
    label: 'Page editor',
    pathname: PAGE_EDITOR_PATH,
    allowedWith: 'Umb.Section.Content',
  },
}

const PAGE_EDITOR_BLOCK = {
  type: 'modal',
  alias: 'Crombolo.Modal.PageEditorBlock',
  name: 'Crombolo Page Editor Block',
  element: () => import('./page-editor-block.js'),
}

const PAGE_EDITOR_FIELD = {
  type: 'propertyContext',
  alias: 'Crombolo.PropertyContext.PageEditorField',
  name: 'Crombolo Page Editor Field',
  // Every editor there is, extensions' own too.
  forPropertyEditorUis: { includes: () => true },
  api: () => import('./page-editor-field.js'),
}

/** What the back office's own screen has and the panel does not. */
const LEFT_OUT = ['Umb.WorkspaceAction.Document.SaveAndPreview']

export const onInit = (host, extensionRegistry) => {
  if (!embedded) return
  // The back office draws its frame around a section; hidden, only the editor shows and is reached.
  host.style.visibility = 'hidden'
  document.head.append(
    Object.assign(document.createElement('style'), { textContent: 'umb-app { min-width: 0; }' }),
  )
  for (const alias of LEFT_OUT) extensionRegistry.exclude(alias)
  extensionRegistry.registerMany([PAGE_EDITOR_SECTION, PAGE_EDITOR_BLOCK, PAGE_EDITOR_FIELD])
}
