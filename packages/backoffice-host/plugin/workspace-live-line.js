/**
 * Story 793: at the top of a page's or Library item's screen in a workspace, whether it is live
 * in Main, and which way it goes when the workspace is published. Drawn by
 * `crombolo-screen-banner`.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { UMB_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/workspace'
import { LIVE_WORDS, standingOf } from './workspace-bar-model.js'
import { LIVE_KINDS, liveOf, watchLive } from './workspace-live.js'

export class CromboloLiveLineElement extends UmbLitElement {
  static properties = {
    entityType: { attribute: false },
    unique: { attribute: false },
    _answer: { state: true },
    _culture: { state: true },
  }
  #stop
  #isNew

  constructor() {
    super()
    this._culture = null
    this.consumeContext(UMB_WORKSPACE_CONTEXT, (context) => {
      this.observe(
        context?.splitView?.firstActiveVariantInfo,
        (variant) => {
          this._culture = variant?.culture ?? null
        },
        'crombolo-live-line-culture',
      )
      this.observe(
        context?.isNew,
        (isNew) => {
          this.#isNew = isNew
          this.#read()
        },
        'crombolo-live-line-new',
      )
    })
  }

  connectedCallback() {
    super.connectedCallback()
    this.#stop = watchLive(() => this.#read())
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.#stop?.()
  }

  willUpdate(changed) {
    if (changed.has('unique') || changed.has('entityType')) {
      this._answer = undefined
      this.#read()
    }
  }

  async #read() {
    const { unique } = this
    // Of one not saved yet there is nothing to ask.
    if (!LIVE_KINDS.includes(this.entityType) || this.#isNew !== false) return
    const answer = await liveOf(unique)
    if (this.unique === unique) this._answer = answer
  }

  render() {
    const { tag, line } = standingOf(this._answer, this._culture)
    if (!tag && !line) return nothing
    return html`<div class="l" role="status">
      ${tag ? html`<uui-tag look="secondary">${LIVE_WORDS.notLive}</uui-tag>` : nothing}
      ${line ? html`<span>${line}</span>` : nothing}
    </div>`
  }

  static styles = css`
    :host {
      display: block;
    }
    .l {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--uui-size-space-3, 9px);
      padding: var(--uui-size-space-3, 9px) var(--uui-size-layout-1, 24px);
      color: var(--uui-color-text-alt);
    }
  `
}

if (!customElements.get('crombolo-live-line'))
  customElements.define('crombolo-live-line', CromboloLiveLineElement)
