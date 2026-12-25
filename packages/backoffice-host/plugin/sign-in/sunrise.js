/**
 * The sunrise look (story 808): the circles behind the sign-in page, and the logo, fields,
 * buttons and words on the dark that it shares with the dialog shown when a session ends.
 *
 * An element using it calls `markContrast(this)` when it connects. High contrast keeps
 * the plain theme's own colours, with no circles.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'

/** Whether the person chose the High contrast theme, kept where the client keeps it. */
export function isHighContrast() {
  try {
    return localStorage.getItem('umb-theme-alias') === 'umb-high-contrast-theme'
  } catch {
    return false
  }
}

export const markContrast = (element) => element.toggleAttribute('high-contrast', isHighContrast())

/** The circles, behind everything else in an element with `circlesStyles`. */
export const circles = () =>
  isHighContrast() ? nothing : html`<div class="circles" aria-hidden="true"><div></div></div>`

/** The logo: `onDark`, or `plain` where the ground is the plain theme's or the system's own light one. */
export const logo = (onDark, plain, alt = '') =>
  isHighContrast()
    ? html`<img id="logo" src=${plain} alt=${alt} />`
    : html`<picture>
        <source media="(forced-colors: active) and (prefers-color-scheme: light)" srcset=${plain} />
        <img id="logo" src=${onDark} alt=${alt} />
      </picture>`

/**
 * Concentric circles, centred below the bottom edge. `--rise` is how far the innermost comes up
 * the window and `--radius` is its radius; the others are in proportion (docs/brand.md).
 */
export const circlesStyles = css`
  :host {
    isolation: isolate;
  }
  .circles {
    position: fixed;
    inset: 0;
    z-index: -1;
    overflow: hidden;
    container-type: size;
    pointer-events: none;
  }
  .circles div {
    --rise: min(max(31cqh, 100cqmin - 424px), 53cqh);
    --radius: calc(135px + 14cqw + 0.65 * var(--rise));
    position: absolute;
    top: calc(100% - var(--rise));
    left: calc(50% - var(--radius));
    width: calc(2 * var(--radius));
    aspect-ratio: 1;
    border-radius: 50%;
    background: var(--crombolo-sunrise-band-four);
    box-shadow:
      0 0 0 calc(0.233 * var(--radius)) var(--crombolo-sunrise-band-three),
      0 0 0 calc(0.55 * var(--radius)) var(--crombolo-sunrise-band-two),
      0 0 0 calc(0.917 * var(--radius)) var(--crombolo-sunrise-band-one);
  }
  @media (forced-colors: active) {
    .circles {
      display: none;
    }
  }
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
  picture {
    display: contents;
  }
  source {
    display: none;
  }
`
