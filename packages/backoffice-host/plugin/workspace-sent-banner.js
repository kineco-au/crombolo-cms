/**
 * Story 668: "Waiting for approval, so it can't be changed." with *View request*, across
 * the top of an item's screen while the tab's workspace waits for approval. Drawn by
 * `crombolo-screen-banner`, above the "Changed in Main" line.
 */
import { LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import { marksNow, watchMarks } from './workspace-marks.js'
import { readOnlyBanner, readOnlyBannerStyles } from './workspace-request.js'

export class CromboloSentBannerElement extends LitElement {
  static properties = { _workspace: { state: true } }

  #stop

  connectedCallback() {
    super.connectedCallback()
    this.#stop = watchMarks(() => this.#read())
    this.#read()
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.#stop?.()
  }

  #read() {
    const { workspace, marks } = marksNow()
    this._workspace = workspace && marks?.sent === true ? workspace : undefined
  }

  render() {
    return this._workspace ? readOnlyBanner(this._workspace) : nothing
  }

  static styles = readOnlyBannerStyles
}

if (!customElements.get('crombolo-sent-banner'))
  customElements.define('crombolo-sent-banner', CromboloSentBannerElement)
