/**
 * `Crombolo.Condition.InBin` (story 1154): an item in the recycle bin; with `may`, one the person
 * may `restore` or `delete`, as the server says.
 */
import { UmbConditionBase } from '@umbraco-cms/backoffice/extension-registry'
import { CromboloBinWatcher } from './recycle-bin-watch.js'

export class CromboloInBinCondition extends UmbConditionBase {
  constructor(host, args) {
    super(host, args)
    this.permitted = false
    new CromboloBinWatcher(this, (item) => {
      const { may } = this.config ?? {}
      this.permitted = Boolean(item && (!may || item.may[may]))
    })
  }
}

export default CromboloInBinCondition

export { CromboloInBinCondition as api }
