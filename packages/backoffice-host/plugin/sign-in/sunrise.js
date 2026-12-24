/**
 * The sunrise look (story 808): the fields, buttons and words on the dark, shared by the
 * sign-in page and the dialog shown when a session ends, and the page's pastry.
 *
 * An element using it calls `markContrast(this)` when it connects. High contrast keeps
 * the plain theme's own colours, with no picture.
 */
import { css, html } from '@umbraco-cms/backoffice/external/lit'

export const GRAPHICS = new URL(
  '../../management/api/v1/security/back-office/graphics/',
  import.meta.url,
).href

/** Whether the person chose the High contrast theme, kept where the client keeps it. */
export function isHighContrast() {
  try {
    return localStorage.getItem('umb-theme-alias') === 'umb-high-contrast-theme'
  } catch {
    return false
  }
}

export const markContrast = (element) => element.toggleAttribute('high-contrast', isHighContrast())

/**
 * The pastry, `--crombolo-sunrise-radius` across its half. A background, not an image:
 * one that is blocked leaves no broken picture.
 */
export const pastry = () => html`
  <div class="pastry" aria-hidden="true">
    <div style="background-image: url(${GRAPHICS}login-pastry)"></div>
  </div>
`

export const sunriseStyles = css`
  :host {
    font-size: 16px;
    line-height: 1.4;
    --uui-button-height: 50px;
    --uui-button-font-size: 16px;
    --uui-button-font-weight: 900;
    --uui-input-height: 50px;
  }
  :host(:not([high-contrast])) {
    color: var(--crombolo-sunrise-ink);
    color-scheme: dark;
    --uui-color-scheme: dark;
    --uui-button-border-radius: 14px;
    --uui-input-border-radius: 14px;
    --uui-input-border-width: 1.5px;
    --uui-input-border-color: var(--crombolo-sunrise-line);
    --uui-input-border-color-hover: var(--crombolo-sunrise-ink);
    --uui-input-border-color-focus: var(--crombolo-sunrise-ink);
    --uui-input-border-color-disabled: var(--crombolo-sunrise-line);
    --uui-color-text: var(--crombolo-sunrise-ink);
    --uui-color-surface: var(--crombolo-sunrise-field);
    --uui-color-disabled: var(--crombolo-sunrise-field);
    --uui-color-disabled-contrast: var(--crombolo-sunrise-ink);
    --uui-color-interactive: var(--crombolo-sunrise-ink);
    --uui-color-interactive-emphasis: var(--crombolo-sunrise-ink);
    --uui-color-default-emphasis: var(--crombolo-sunrise-ink);
    --uui-color-border-standalone: var(--crombolo-sunrise-line);
    --uui-focus-outline-color: var(--crombolo-sunrise-ink);
    --uui-color-focus: var(--crombolo-sunrise-ink);
    --uui-color-positive: var(--crombolo-sunrise-button);
    --uui-color-positive-emphasis: var(--crombolo-sunrise-button-hover);
    --uui-color-positive-contrast: var(--crombolo-sunrise-button-text);
    --uui-color-danger: var(--crombolo-sunrise-refusal);
    --uui-color-danger-standalone: var(--crombolo-sunrise-refusal);
    --uui-color-invalid: var(--crombolo-sunrise-refusal-line);
    --uui-color-invalid-standalone: var(--crombolo-sunrise-refusal);
  }
  :host([high-contrast]) {
    color: var(--uui-color-text);
    --uui-button-border-radius: 4px;
    --uui-input-border-radius: 4px;
    --uui-input-border-width: 2px;
    --uui-color-interactive: var(--uui-color-text);
    --uui-color-positive: var(--uui-color-text);
    --uui-color-positive-emphasis: #333;
  }
  h1 {
    margin: 0;
    font-size: 28px;
    font-weight: 900;
    letter-spacing: -0.01em;
    line-height: 1.08;
  }
  p {
    margin: 0;
  }
  uui-input {
    --uui-input-padding: 1px 14px;
  }
  uui-button[look='outline'] {
    --uui-button-font-size: 15px;
    --uui-button-font-weight: 700;
  }
  #error {
    color: var(--uui-color-danger-standalone);
    font-size: 15px;
    font-weight: 700;
  }
  .pastry {
    position: absolute;
    left: 50%;
    width: calc(2 * var(--crombolo-sunrise-radius));
    height: calc(2 * var(--crombolo-sunrise-radius));
    margin-left: calc(-1 * var(--crombolo-sunrise-radius));
    border-radius: 50%;
    pointer-events: none;
  }
  .pastry div {
    height: 100%;
    background-size: 100%;
  }
  @media (forced-colors: active) {
    .pastry {
      display: none;
    }
  }
`
