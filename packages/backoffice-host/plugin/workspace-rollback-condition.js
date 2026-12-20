/**
 * `Crombolo.Condition.InWorkspace` (story 691): whether the tab works in a workspace, `match`
 * true, or in Main, `match` false. Rolling back is Umbraco's own in Main and the workspace's
 * screen in one, so each rollback action shows where it belongs.
 */
import { UmbConditionBase } from '@umbraco-cms/backoffice/extension-registry'
import { workspaceHeaders } from './workspace-client.js'
import { WORKSPACE_CHOSEN } from './workspace-contract.js'

/** Whether the tab's requests go to a workspace. Pure but for the tab's own choice. */
export const inAWorkspace = (headers = workspaceHeaders()) => Object.keys(headers).length > 0

export class CromboloInWorkspaceCondition extends UmbConditionBase {
  #check = () => {
    this.permitted = inAWorkspace() === (this.config?.match !== false)
  }

  constructor(host, args) {
    super(host, args)
    this.#check()
    window.addEventListener(WORKSPACE_CHOSEN, this.#check)
  }

  destroy() {
    window.removeEventListener(WORKSPACE_CHOSEN, this.#check)
    super.destroy()
  }
}

export default CromboloInWorkspaceCondition

export { CromboloInWorkspaceCondition as api }
