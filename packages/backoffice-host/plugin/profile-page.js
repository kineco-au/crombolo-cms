/**
 * The page *Your profile* (story 870): the person's own card, then every `userProfileApp`, ours,
 * the client's and extensions', by weight.
 */
import { css, html } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import './profile-card.js'
import { isOnPage } from './profile-model.js'

export default class CromboloProfilePageElement extends UmbLitElement {
  render() {
    return html`<umb-section-main>
      <div class="page">
        <h1>${this.localize.term('user_yourProfile')}</h1>
        <crombolo-profile-card></crombolo-profile-card>
        <umb-extension-slot type="userProfileApp" .filter=${isOnPage}></umb-extension-slot>
      </div>
    </umb-section-main>`
  }

  static styles = css`
    :host {
      flex: 1 1 auto;
      height: 100%;
      display: flex;
    }
    umb-section-main {
      flex: 1 1 auto;
      min-width: 0;
    }
    .page {
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      gap: 20px;
      width: 100%;
      max-width: 860px;
      margin: 0 auto;
      padding: 28px 24px 48px;
      font-size: 15px;
    }
    h1 {
      margin: 0;
      font-size: 28px;
      font-weight: 700;
    }
    umb-extension-slot {
      display: flex;
      flex-direction: column;
      gap: 20px;
    }
  `
}

customElements.define('crombolo-profile-page', CromboloProfilePageElement)

export { CromboloProfilePageElement as element }
