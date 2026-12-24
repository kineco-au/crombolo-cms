/**
 * Story 668: "Waiting for approval, so it can't be changed." with *View request*, across
 * the top of an item's screen while the tab's workspace waits for approval. Drawn by
 * `crombolo-screen-banner`, above the "Changed in Main" line.
 */
import { LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import { marksNow, watchMarks } from './workspace-marks.js'
import { readOnlyBanner, readOnlyBannerStyles } from './workspace-request.js'
import { readOnlyLine } from './workspace-request-model.js'
import { reviewingNow, watchReview } from './workspace-review-bar.js'

export class CromboloSentBannerElement extends LitElement {
  static properties = { _workspace: { state: true }, _line: { state: true } }

  #stop

  connectedCallback() {
    super.connectedCallback()
    const stops = [watchMarks(() => this.#read()), watchReview(() => this.#read())]
    this.#stop = () => {
      for (const stop of stops) stop()
    }
    this.#read()
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.#stop?.()
  }

  #read() {
    const { workspace, marks } = marksNow()
    // Story 667: an approver looking round it has the review bar instead.
    this._workspace = workspace && marks?.sent === true && !reviewingNow() ? workspace : undefined
    this._line = readOnlyLine(marks)
  }

  render() {
    return this._workspace ? readOnlyBanner(this._workspace, undefined, this._line) : nothing
  }

  static styles = readOnlyBannerStyles
}

if (!customElements.get('crombolo-sent-banner'))
  customElements.define('crombolo-sent-banner', CromboloSentBannerElement)
