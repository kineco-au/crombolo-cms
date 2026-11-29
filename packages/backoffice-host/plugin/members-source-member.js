/**
 * A member's editor while the site holding the members isn't answering (story 461): the
 * workspace's routes show the line and Try again in place of the form, and the editor
 * opens afresh once that site answers. Registered by `members-source.js`.
 */
import { UmbControllerBase } from '@umbraco-cms/backoffice/class-api'
import { UMB_MEMBER_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/member'
import { awayRoute, checkSource, sourceState } from './members-source.js'

export class CromboloMemberSourceAway extends UmbControllerBase {
  #stop
  #replaced = false

  constructor(host) {
    super(host)
    this.consumeContext(UMB_MEMBER_WORKSPACE_CONTEXT, (workspace) => {
      this.#stop?.()
      if (!workspace?.routes) return
      const original = workspace.routes.getRoutes().filter((route) => route.path !== '**')
      const apply = (answer) => {
        if (answer?.answering === false && !this.#replaced) {
          this.#replaced = true
          workspace.routes.setRoutes(original.map(awayRoute))
        } else if (answer?.answering === true && this.#replaced) {
          // What the editor asked for while the site was away failed: open it afresh.
          window.location.reload()
        }
      }
      apply(sourceState.get())
      this.#stop = sourceState.subscribe(apply)
      void checkSource()
    })
  }

  destroy() {
    this.#stop?.()
    super.destroy()
  }
}

export { CromboloMemberSourceAway as api }
