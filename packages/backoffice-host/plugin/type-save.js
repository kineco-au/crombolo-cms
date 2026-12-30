/**
 * Save for a page or block type (story 501): the type, its template and its file in one.
 * A template that does not compile is refused before anything is written, so neither it
 * nor the type is saved. Registered by `type-tabs.js`.
 */
import { UmbSubmitWorkspaceAction } from '@umbraco-cms/backoffice/workspace'
import { asFormType, isFormType } from './form-field-model.js'
import { saves } from './saved-in.js'
import { CROMBOLO_TYPE_FILES_CONTEXT } from './type-files-context.js'

export const DESIGN_UNSAVED = 'Design has changes of its own. Save them or undo them first.'

/** Saves what the type's editor holds, as one save; a refusal is shown on its tab and rejects. */
export const saveType = (workspace, files) => saves.together(() => saveParts(workspace, files))

async function saveParts(workspace, files) {
  const known = files?.getFiles()
  // Story 747: a new form's type says that it is one.
  const type = workspace.structure?.getOwnerContentType?.()
  if (!known && type && isFormType(type, globalThis.location?.pathname))
    workspace.structure.updateOwnerContentType(asFormType(type))
  if (!known) return workspace.requestSubmit()
  if (!(await files.templateCompiles())) throw new Error('The template does not compile.')
  if (files.sourceChanged()) {
    if (workspace.getHasUnpersistedChanges?.()) {
      files.refuse('source', DESIGN_UNSAVED)
      throw new Error(DESIGN_UNSAVED)
    }
    if (!(await files.saveSource())) throw new Error('The file was not saved.')
    await workspace.reload?.()
  } else if (known.editable?.type) {
    await workspace.requestSubmit()
  }
  if (!(await files.saveTemplate())) throw new Error('The template was not saved.')
  await files.reload()
}

export class CromboloTypeSaveAction extends UmbSubmitWorkspaceAction {
  async execute() {
    await this._retrieveWorkspaceContext
    const files = await this.getContext(CROMBOLO_TYPE_FILES_CONTEXT).catch(() => undefined)
    return saveType(this._workspaceContext, files)
  }
}

export { CromboloTypeSaveAction as api }
