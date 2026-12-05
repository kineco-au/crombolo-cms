/**
 * The Preview button's menu (story 501): the type's recent pages, each previewed when
 * chosen. `crombolo-type-preview-pages`.
 */
import { html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { UmbWorkspaceActionMenuItemBase } from '@umbraco-cms/backoffice/workspace'
import { CROMBOLO_TYPE_FILES_CONTEXT } from './type-files-context.js'
import { previewType } from './type-preview.js'

export class CromboloTypePreviewPagesElement extends UmbLitElement {
  static properties = { _pages: { state: true } }

  constructor() {
    super()
    this.consumeContext(CROMBOLO_TYPE_FILES_CONTEXT, (context) => {
      this.observe(context?.files, (files) => (this._pages = files?.pages ?? []), '_pages')
    })
  }

  render() {
    if (!this._pages?.length) return nothing
    return this._pages.map(
      (page) => html`<uui-menu-item
        label=${page.name}
        @click-label=${() => previewType(this, page).catch(() => {})}></uui-menu-item>`,
    )
  }
}

customElements.define('crombolo-type-preview-pages', CromboloTypePreviewPagesElement)

export class CromboloTypePreviewPagesApi extends UmbWorkspaceActionMenuItemBase {}

export { CromboloTypePreviewPagesApi as api, CromboloTypePreviewPagesElement as element }
