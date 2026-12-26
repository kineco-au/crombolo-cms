/**
 * `Crombolo.Condition.HistoryOpen` (story 714): whether the item's History tab is open,
 * `match` true, or not, `match` false, as the bar at the foot holds one's buttons or the other's.
 */
import { UMB_DOCUMENT_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/document'
import { UMB_ELEMENT_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/element'
import { UmbConditionBase } from '@umbraco-cms/backoffice/extension-registry'
import { UMB_MEDIA_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/media'
import { barOf, onBar } from './history-bar.js'

export class CromboloHistoryOpenCondition extends UmbConditionBase {
  #key
  #stop

  #check = () => {
    const open = Boolean(this.#key) && barOf(this.#key) !== undefined
    this.permitted = open === (this.config?.match !== false)
  }

  constructor(host, args) {
    super(host, args)
    this.#check()
    this.#stop = onBar(this.#check)
    for (const token of [
      UMB_DOCUMENT_WORKSPACE_CONTEXT,
      UMB_ELEMENT_WORKSPACE_CONTEXT,
      UMB_MEDIA_WORKSPACE_CONTEXT,
    ])
      this.consumeContext(token, (context) => {
        if (!context) return
        this.observe(context.unique, (unique) => {
          this.#key = unique
          this.#check()
        })
      })
  }

  destroy() {
    this.#stop?.()
    super.destroy()
  }
}

export { CromboloHistoryOpenCondition as api }
