/**
 * Story 785: the back office's half of `@crombolo/crombolo/publishing`. It answers the call's
 * ask for what is typed in a page open in this tab, and once the call has done its work opens
 * the page again as saved.
 */
import { EDITOR_VALUES, PUBLISHED } from './publishing-contract.js'
import { editedAt, showsPage, typedIn } from './publishing-editor-model.js'

/** The document editors open in this tab. */
export const openEditors = new Set()

export const PUBLISHING_EDITOR = {
  type: 'workspaceContext',
  alias: 'Crombolo.WorkspaceContext.PublishingEditor',
  name: 'Crombolo Publishing Editor',
  api: () => import('./publishing-editor-context.js'),
  conditions: [{ alias: 'Umb.Condition.WorkspaceAlias', match: 'Umb.Workspace.Document' }],
}

const editorOf = (page) => [...openEditors].find((editor) => showsPage(editor, page))

const typedInEditor = (editor) =>
  typedIn({
    data: editor.getData?.(),
    isNew: editor.getIsNew?.() === true,
    changed: editor.getHasUnpersistedChanges?.() === true,
    parent: editor._internal_getCreateUnderParent?.(),
  })

export const onInit = (_host, extensionRegistry) => {
  extensionRegistry.register(PUBLISHING_EDITOR)
  window.addEventListener(EDITOR_VALUES, (event) => {
    const editor = editorOf(event.detail?.page)
    if (!editor) return
    event.preventDefault()
    event.detail.resolve(typedInEditor(editor))
  })
  window.addEventListener(PUBLISHED, (event) => {
    const { page, answer } = event.detail ?? {}
    const editor = editorOf(page)
    if (!editor) return
    const made = answer?.pages?.[0]?.key
    if (editor.getIsNew?.() && made) history.pushState(null, '', editedAt(document.baseURI, made))
    else editor.reload?.()
  })
}
