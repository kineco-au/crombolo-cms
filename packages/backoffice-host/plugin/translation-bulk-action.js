/** Opens Send for translation for the pages chosen in a list (story 585). */
import { UmbEntityBulkActionBase } from '@umbraco-cms/backoffice/entity-bulk-action'
import { umbOpenModal } from '@umbraco-cms/backoffice/modal'
import { SEND_MODAL } from './translation.js'

export class CromboloTranslateBulkAction extends UmbEntityBulkActionBase {
  async execute() {
    await umbOpenModal(this, SEND_MODAL, {
      modal: { type: 'sidebar', size: 'small' },
      data: { pages: [...this.selection] },
    }).catch(() => undefined)
  }
}

export { CromboloTranslateBulkAction as api }
