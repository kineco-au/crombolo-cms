/** Story 1149: Changes, a place under Content with a layout of its own: the list, or one's page. */
import { css, html } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import './change-page.js'
import './changes-list.js'
import { chosenChange, watchWorkspaces } from './workspaces-state.js'

export class CromboloChangesSectionElement extends UmbLitElement {
  static properties = { _change: { state: true } }

  #stop
  #follow = () => {
    this._change = chosenChange()
  }

  connectedCallback() {
    super.connectedCallback()
    this.#follow()
    this.#stop = watchWorkspaces(this.#follow)
    window.addEventListener('changestate', this.#follow)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.#stop?.()
    window.removeEventListener('changestate', this.#follow)
  }

  static styles = css`
    :host {
      flex: 1 1 auto;
      height: 100%;
      display: flex;
    }
    umb-section-main {
      flex: 1 1 auto;
    }
  `

  render() {
    return html`<umb-section-main><umb-body-layout>
      ${
        this._change
          ? html`<crombolo-change-page .change=${this._change}></crombolo-change-page>`
          : html`<crombolo-changes-list></crombolo-changes-list>`
      }
    </umb-body-layout></umb-section-main>`
  }
}

customElements.define('crombolo-changes-section', CromboloChangesSectionElement)

export { CromboloChangesSectionElement as element }
