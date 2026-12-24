/**
 * Story 785: each document editor open in the tab, kept so `@crombolo/crombolo/publishing` saves
 * what is typed in it first. Registered by `publishing.js`.
 */
import { UmbControllerBase } from '@umbraco-cms/backoffice/class-api'
import { UMB_DOCUMENT_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/document'
import { openEditors } from './publishing.js'

export class CromboloPublishingEditor extends UmbControllerBase {
  #editor

  constructor(host) {
    super(host)
    this.consumeContext(UMB_DOCUMENT_WORKSPACE_CONTEXT, (editor) => {
      if (this.#editor) openEditors.delete(this.#editor)
      this.#editor = editor
      if (editor) openEditors.add(editor)
    })
  }

  destroy() {
    if (this.#editor) openEditors.delete(this.#editor)
    super.destroy()
  }
}

export { CromboloPublishingEditor as api }
