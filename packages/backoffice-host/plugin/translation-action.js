/** Opens New translation job for a page or a dictionary item (stories 585, 600). */
import { UmbEntityActionBase } from '@umbraco-cms/backoffice/entity-action'
import { openNewJob } from './translation-nav.js'

export class CromboloTranslateAction extends UmbEntityActionBase {
  async execute() {
    const chosen = [this.args.unique]
    openNewJob(this.args.entityType === 'dictionary' ? { dictionary: chosen } : { pages: chosen })
  }
}

export { CromboloTranslateAction as api }
