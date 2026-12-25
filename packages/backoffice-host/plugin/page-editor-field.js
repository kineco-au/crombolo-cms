/** The field a click on the page opened (story 582): shown as chosen, in view and ready to type in. */

import { UMB_BLOCK_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/block'
import { UmbControllerBase } from '@umbraco-cms/backoffice/class-api'
import { UMB_PROPERTY_CONTEXT } from '@umbraco-cms/backoffice/property'
import { opening } from './page-editor-opening.js'

const BLUE = '#1b6fd1'
const CHOSEN = `
  margin: 0 -17px;
  padding: 0 17px;
  background: color-mix(in srgb, ${BLUE} 8%, var(--uui-color-surface));
  box-shadow: inset 3px 0 0 ${BLUE};
  --uui-color-focus: ${BLUE};
`

export default class CromboloPageEditorField extends UmbControllerBase {
  #property
  #block
  #shown = false

  constructor(host) {
    super(host)
    this.consumeContext(UMB_PROPERTY_CONTEXT, (property) => {
      this.#property = property
      this.#draw()
    })
    this.consumeContext(UMB_BLOCK_WORKSPACE_CONTEXT, (block) => {
      this.#block = block
      this.#draw()
    })
    opening.addEventListener('change', this.#draw)
  }

  destroy() {
    opening.removeEventListener('change', this.#draw)
    super.destroy()
  }

  #isChosen() {
    const { chosen, levels } = opening
    if (!chosen || this.#property?.getAlias() !== chosen.alias) return false
    const key = levels[chosen.depth]?.key
    return key === this.#block?.getData()?.key
  }

  #draw = () => {
    const is = this.#isChosen()
    if (is === this.#shown) return
    this.#shown = is
    const element = this.getHostElement()
    element.style.cssText = is ? CHOSEN : ''
    if (!is) return
    requestAnimationFrame(() => {
      element.scrollIntoView({ block: 'nearest' })
      this.#property?.getEditor()?.focus()
    })
  }
}
export { CromboloPageEditorField as api }
