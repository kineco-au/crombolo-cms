/**
 * `Crombolo.Condition.Analytics` (story 602): what shows only where there is something to show.
 * `setUp` for a page's Analytics tab and Insights' Top pages, `searches` for Site searches.
 */
import { UmbConditionBase } from '@umbraco-cms/backoffice/extension-registry'
import { analyticsStatus } from './analytics-client.js'

export class CromboloAnalyticsCondition extends UmbConditionBase {
  constructor(host, args) {
    super(host, args)
    const wanted = args?.config?.match ?? 'setUp'
    this.permitted = false
    analyticsStatus().then((status) => {
      this.permitted = status[wanted] === true
    })
  }
}

export default CromboloAnalyticsCondition

export { CromboloAnalyticsCondition as api }
