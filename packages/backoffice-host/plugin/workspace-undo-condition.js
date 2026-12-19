/**
 * `Crombolo.Condition.ChangedInWorkspace` (story 677): an item the tab's workspace changed,
 * which "Undo change" can put back, in its tree menu and its own Actions.
 */
import { UMB_ENTITY_CONTEXT } from '@umbraco-cms/backoffice/entity'
import { UmbConditionBase } from '@umbraco-cms/backoffice/extension-registry'
import { watchMarks } from './workspace-marks.js'
import { undoTarget } from './workspace-undo.js'

export class CromboloChangedInWorkspaceCondition extends UmbConditionBase {
  #unique
  #stop

  constructor(host, args) {
    super(host, args)
    this.permitted = false
    this.consumeContext(UMB_ENTITY_CONTEXT, (entity) => {
      this.observe(entity?.unique, (unique) => {
        this.#unique = unique
        this.#check()
      })
    })
    this.#stop = watchMarks(() => this.#check())
  }

  #check() {
    this.permitted = this.#unique !== undefined && undoTarget(this.#unique) !== undefined
  }

  destroy() {
    this.#stop?.()
    super.destroy()
  }
}

export default CromboloChangedInWorkspaceCondition

export { CromboloChangedInWorkspaceCondition as api }
