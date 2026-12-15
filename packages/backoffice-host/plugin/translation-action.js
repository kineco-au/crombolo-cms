/** Opens Send for translation for a page or a dictionary item (story 585). */
import { UmbEntityActionBase } from '@umbraco-cms/backoffice/entity-action'
import { umbOpenModal } from '@umbraco-cms/backoffice/modal'
import { SEND_MODAL } from './translation.js'

export class CromboloTranslateAction extends UmbEntityActionBase {
  async execute() {
    const chosen = [this.args.unique]
    await umbOpenModal(this, SEND_MODAL, {
      modal: { type: 'sidebar', size: 'small' },
      data: this.args.entityType === 'dictionary' ? { dictionary: chosen } : { pages: chosen },
    }).catch(() => undefined)
  }
}

export { CromboloTranslateAction as api }
