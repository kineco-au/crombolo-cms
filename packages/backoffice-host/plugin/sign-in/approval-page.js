/**
 * What the pages a command-line sign-in, an agent and a push are approved on share
 * (story 810): the sign-in page's circles with a dark card over them, the logo once on the card.
 *
 * An element using it calls `markContrast(this)` when it connects.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { circles, circlesStyles, logo, sunriseStyles } from './sunrise.js'

/** `logoImage` is the light-lettered logo; the plain one has the same address without `-dark`. */
export const approvalPage = (logoImage, body) => html`
  ${circles()}
  <div id="layout">
    <div id="card">
      ${logoImage ? logo(logoImage, logoImage.replace(/-dark$/, '')) : nothing}
      ${body}
    </div>
  </div>
`

export const approvalStyles = [
  sunriseStyles,
  circlesStyles,
  css`
    :host {
      display: block;
      height: 100vh;
      height: 100dvh;
      overflow: hidden auto;
      background: var(--uui-color-background);
    }
    :host(:not([high-contrast])) {
      background: var(--crombolo-sunrise-sky);
    }
    #layout {
      display: grid;
      grid-template-columns: minmax(0, 430px);
      place-content: center;
      box-sizing: border-box;
      min-height: 100%;
      padding: 16px;
    }
    #card,
    form {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    #card {
      box-sizing: border-box;
      padding: 26px 30px;
      border: 1px solid var(--crombolo-sunrise-edge);
      border-radius: 28px;
      background: var(--crombolo-sunrise-sky);
      box-shadow: 0 24px 60px rgb(30 10 0 / 45%);
      overflow-wrap: anywhere;
    }
    :host([high-contrast]) #card {
      border: 3px solid;
      border-radius: 0;
      background: var(--uui-color-surface);
      box-shadow: none;
    }
    #logo {
      align-self: center;
      height: 30px;
    }
    uui-loader {
      color: inherit;
    }
    #actions {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-top: 4px;
    }
    @media (forced-colors: active) {
      #card {
        border: 3px solid;
      }
    }
    @media (max-width: 480px) {
      h1 {
        font-size: 23px;
      }
      #actions {
        grid-template-columns: 1fr;
        gap: 14px;
        margin-top: 0;
      }
    }
  `,
]
