/**
 * Live Content and Live Media (story 546): the live site's pages and media on the live side,
 * read-only, in the frame every live section shares (`live-frame.js`): the tree beside the
 * item the address names. Drawn in place of `umb-section-default` by each section's
 * `sectionLayout`.
 */
import { css, html } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { keyAt } from './live-items.js'
import { backOfficeBase, below } from './sides.js'
import './live-frame.js'
import './live-item-view.js'
import './live-tree.js'

const LIVE_MEDIA = 'Crombolo.Section.LiveMedia'

export class CromboloLiveContentSectionElement extends UmbLitElement {
  static properties = {
    manifest: { attribute: false },
    _key: { state: true },
  }

  #follow = () => {
    this._key = keyAt(this.#kind(), below(location.pathname, backOfficeBase()))
  }

  #kind() {
    return this.manifest?.alias === LIVE_MEDIA ? 'media' : 'content'
  }

  connectedCallback() {
    super.connectedCallback()
    this.#follow()
    window.addEventListener('changestate', this.#follow)
    window.addEventListener('popstate', this.#follow)
    window.addEventListener('navigationend', this.#follow)
  }

  disconnectedCallback() {
    window.removeEventListener('changestate', this.#follow)
    window.removeEventListener('popstate', this.#follow)
    window.removeEventListener('navigationend', this.#follow)
    super.disconnectedCallback()
  }

  willUpdate(changed) {
    if (changed.has('manifest')) this.#follow()
  }

  #reveal(event) {
    this.renderRoot.querySelector('crombolo-live-tree')?.reveal(event.detail?.chain)
  }

  render() {
    const kind = this.#kind()
    return html`<crombolo-live-frame>
      <crombolo-live-tree slot="sidebar" .kind=${kind} .current=${this._key}></crombolo-live-tree>
      <crombolo-live-item-view
        slot="main"
        .kind=${kind}
        .key=${this._key}
        @crombolo-live-item=${(event) => this.#reveal(event)}
      ></crombolo-live-item-view>
    </crombolo-live-frame>`
  }

  static styles = css`
    :host {
      flex: 1 1 auto;
      height: 100%;
      display: flex;
    }
    crombolo-live-frame {
      flex: 1 1 auto;
    }
  `
}

customElements.define('crombolo-live-content-section', CromboloLiveContentSectionElement)

export default CromboloLiveContentSectionElement
export { CromboloLiveContentSectionElement as element }
