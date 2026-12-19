/**
 * `Crombolo.Condition.ChangedInMain` (story 679): an item the tab's workspace changed that Main
 * has changed since, in a workspace not read only, for *Update from Main* in its Actions.
 */
import { UMB_ENTITY_CONTEXT } from '@umbraco-cms/backoffice/entity'
import { UmbConditionBase } from '@umbraco-cms/backoffice/extension-registry'
import { changedInMainOf } from './workspace-client.js'
import { marksNow, watchMarks } from './workspace-marks.js'

export class CromboloChangedInMainCondition extends UmbConditionBase {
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
    const { marks } = marksNow()
    this.permitted =
      this.#unique !== undefined && marks?.readOnly !== true && changedInMainOf(marks, this.#unique)
  }

  destroy() {
    this.#stop?.()
    super.destroy()
  }
}

export default CromboloChangedInMainCondition

export { CromboloChangedInMainCondition as api }
