/**
 * `Crombolo.Condition.Side`: an extension shown on one side only (story 547), `match` naming
 * it (`here` by default). Approvals' requests are this side's; its live side is form entries.
 */
import { UmbConditionBase } from '@umbraco-cms/backoffice/extension-registry'
import { currentSide } from './sides.js'

export class CromboloSideCondition extends UmbConditionBase {
  constructor(host, args) {
    super(host, args)
    this.permitted = currentSide() === (args?.config?.match ?? 'here')
  }
}

export default CromboloSideCondition

export { CromboloSideCondition as api }
