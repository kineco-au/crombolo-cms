/**
 * Story 523: a new content type asks for its kind first, in the back office's create
 * dialog. Each option opens a new, unsaved editor at the address that says its kind and
 * the folder it was made from, which the save carries to the server.
 */
import { UmbEntityCreateOptionActionBase } from '@umbraco-cms/backoffice/entity-create-option-action'
import { UmbModalToken, umbOpenModal } from '@umbraco-cms/backoffice/modal'
import { newTypeHref } from './type-tree-model.js'

/** What the dialog is asked for: its options are those made for this. */
export const NEW_CONTENT_TYPE = 'crombolo-new-content-type'

const CREATE_OPTIONS = new UmbModalToken('Umb.Modal.Entity.CreateOptionActionList', {
  modal: { type: 'dialog' },
})

/** Opens the dialog for a type made in `folder` ('' for the top). */
export const askNewContentType = (host, folder) =>
  umbOpenModal(host, CREATE_OPTIONS, {
    data: { entityType: NEW_CONTENT_TYPE, unique: folder },
  }).catch(() => undefined)

class CromboloNewContentTypeOption extends UmbEntityCreateOptionActionBase {
  async getHref() {
    // A path, not a URL: the dialog opens an address starting `http` in a new tab.
    const to = new URL(newTypeHref(this.args.meta.preset, this.args.unique ?? ''), document.baseURI)
    return `${to.pathname}${to.search}`
  }
}

export { CromboloNewContentTypeOption as api }
