/** Story 1154: *Restore* and *Delete* for an item in the recycle bin, in its bar and its menu, and the way back. */
import { UmbEntityActionBase } from '@umbraco-cms/backoffice/entity-action'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { UmbWorkspaceActionBase } from '@umbraco-cms/backoffice/workspace'
import { deleteItem, restoreItem } from './recycle-bin-actions.js'
import { binnedItem } from './recycle-bin-client.js'
import { binPath, BIN_WORDS as WORDS } from './recycle-bin-list-model.js'
import { CromboloBinWatcher } from './recycle-bin-watch.js'

const DOES = { restore: restoreItem, delete: deleteItem }

export class CromboloBinWorkspaceAction extends UmbWorkspaceActionBase {
  #item

  constructor(host, args) {
    super(host, args)
    new CromboloBinWatcher(this, (item) => {
      this.#item = item
    })
  }

  async execute() {
    if (this.#item) await DOES[this.args.meta.does](this, this.#item)
  }
}

export class CromboloBinEntityAction extends UmbEntityActionBase {
  async execute() {
    const item = await binnedItem(this.args.unique)
    if (item) await DOES[this.args.meta.does](this, item)
  }
}

export class CromboloBackToBinElement extends UmbLitElement {
  static properties = { _item: { state: true } }

  constructor() {
    super()
    new CromboloBinWatcher(this, (item) => {
      this._item = item
    })
  }

  render() {
    return this._item ? html`<a href=${binPath(this._item.kind)}>${WORDS.back}</a>` : nothing
  }

  static styles = css`
    a {
      display: inline-flex;
      align-items: center;
      min-height: 44px;
      padding: 0 var(--uui-size-layout-1);
      color: var(--uui-color-interactive-emphasis);
    }
  `
}

if (!customElements.get('crombolo-back-to-bin'))
  customElements.define('crombolo-back-to-bin', CromboloBackToBinElement)
