/** Tells the comments which page the editor has open (story 583). */
import { UmbContextBase } from '@umbraco-cms/backoffice/class-api'
import { UMB_DOCUMENT_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/document'
import { commentsHere, commentsState } from './comments-state.js'

export class CromboloCommentsWorkspaceContext extends UmbContextBase {
  #key

  constructor(host) {
    super(host, 'Crombolo.WorkspaceContext.Comments')
    if (!commentsHere()) return
    this.consumeContext(UMB_DOCUMENT_WORKSPACE_CONTEXT, (workspace) => {
      if (!workspace) return
      this.observe(workspace.data, () => this.#follow(workspace), 'data')
      this.observe(workspace.isNew, () => this.#follow(workspace), 'isNew')
    })
  }

  /** One in the recycle bin has none to show: they wait there with it. */
  #follow(workspace) {
    const page = workspace.getData()
    const key = page && !page.isTrashed && !workspace.getIsNew?.() ? page.unique : undefined
    if (key === this.#key) return
    if (this.#key) commentsState.closed(this.#key)
    this.#key = key
    if (key) commentsState.opened(key)
  }

  destroy() {
    if (this.#key) commentsState.closed(this.#key)
    super.destroy()
  }
}

export { CromboloCommentsWorkspaceContext as api }
