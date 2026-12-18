/** Opens New translation job for the pages chosen in a list (stories 585, 600). */
import { UmbEntityBulkActionBase } from '@umbraco-cms/backoffice/entity-bulk-action'
import { openNewJob } from './translation-nav.js'

export class CromboloTranslateBulkAction extends UmbEntityBulkActionBase {
  async execute() {
    openNewJob({ pages: [...this.selection] })
  }
}

export { CromboloTranslateBulkAction as api }
