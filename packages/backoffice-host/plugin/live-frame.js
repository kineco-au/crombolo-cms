/**
 * The frame of a section on the live side that shows what the live site holds (story 546):
 * its sidebar beside its page, as the plugin's other sections are laid out, the page alone, or
 * (`bare`) a section that lays itself out, as Approvals does on both sides (story 547). A read that fails inside it is sent up (`tellProblem`): a live site on a release
 * without what is read is said in place of everything, and one that stopped answering shows
 * the live side's one away page (`live-site-away.js`). Used by every such section, so each
 * says these the same way.
 */
import { css, html } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { LIVE_PROBLEM_EVENT, mayBeAway, needsNewerWords } from './live-reads.js'
import { checkLiveSite, liveSiteState } from './live-site.js'
import { awayPage } from './live-site-away.js'
import { SPLIT_STYLES, savedPosition, savePosition } from './section-split.js'
import { opensFor } from './sides.js'

export class CromboloLiveFrameElement extends UmbLitElement {
  static properties = {
    single: { type: Boolean },
    bare: { type: Boolean },
    _needsNewer: { state: true },
    _away: { state: true },
  }

  #checking = false

  constructor() {
    super()
    this.single = false
    this.bare = false
    this.addEventListener(LIVE_PROBLEM_EVENT, (event) => {
      event.stopPropagation()
      this.#take(/** @type {CustomEvent} */ (event).detail)
    })
  }

  async #take(problem) {
    if (problem?.kind === 'needs-newer-release') {
      this._needsNewer = needsNewerWords(problem, liveSiteState.get()?.names?.live)
      return
    }
    if (!mayBeAway(problem) || this._away || this.#checking) return
    this.#checking = true
    const answer = await checkLiveSite({ fresh: true })
    this.#checking = false
    // The away page opens the section afresh once the live site answers again.
    if (!opensFor(answer)) this._away = awayPage()
  }

  render() {
    if (this._away) return this._away
    if (this._needsNewer)
      return html`<uui-box>
        <div role="status" data-mark="live-needs-newer"><h2>${this._needsNewer}</h2></div>
      </uui-box>`
    if (this.bare) return html`<slot name="main"></slot>`
    if (this.single) return html`<umb-section-main><slot name="main"></slot></umb-section-main>`
    return html`<umb-split-panel
      lock="start"
      snap="300px"
      .position=${savedPosition() ?? 'var(--umb-split-panel-initial-position)'}
      @position-changed=${savePosition}
    >
      <umb-section-sidebar slot="start"><slot name="sidebar"></slot></umb-section-sidebar>
      <umb-section-main slot="end"><slot name="main"></slot></umb-section-main>
    </umb-split-panel>`
  }

  static styles = [
    SPLIT_STYLES,
    css`
      :host {
        flex: 1 1 auto;
        height: 100%;
        display: flex;
      }
      umb-section-main {
        flex: 1 1 auto;
      }
      uui-box {
        flex: 1 1 auto;
        align-self: flex-start;
        margin: var(--uui-size-layout-1);
      }
      h2 {
        margin: 0;
        font-size: var(--uui-type-h5-size);
      }
    `,
  ]
}

customElements.define('crombolo-live-frame', CromboloLiveFrameElement)
