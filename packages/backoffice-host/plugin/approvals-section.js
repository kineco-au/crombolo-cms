/**
 * Approvals where a live site is named (story 547): on this side the section as Umbraco draws
 * it, and on the live side the same in the frame every live section shares (`live-frame.js`),
 * so a live site that stops answering, or runs an older release, is said for the whole
 * section. Drawn in place of `umb-section-default` by the `sectionLayout` `live-site.js`
 * registers.
 */
import '@umbraco-cms/backoffice/section'
import { css, html } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { currentSide } from './sides.js'
import './live-frame.js'

export class CromboloApprovalsSectionElement extends UmbLitElement {
  static properties = {
    manifest: { attribute: false },
  }

  render() {
    if (currentSide() !== 'live')
      return html`<umb-section-default .manifest=${this.manifest}></umb-section-default>`
    return html`<crombolo-live-frame bare>
      <umb-section-default slot="main" .manifest=${this.manifest}></umb-section-default>
    </crombolo-live-frame>`
  }

  static styles = css`
    :host,
    crombolo-live-frame {
      flex: 1 1 auto;
      height: 100%;
      display: flex;
    }
    umb-section-default {
      flex: 1 1 auto;
    }
  `
}

customElements.define('crombolo-approvals-section', CromboloApprovalsSectionElement)

export default CromboloApprovalsSectionElement
export { CromboloApprovalsSectionElement as element }
