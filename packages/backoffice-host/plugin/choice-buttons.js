/**
 * One choice of several, drawn as a row of joined buttons (story 275): real radio
 * inputs, so a screen reader hears a group of choices and the arrow keys move between
 * them, where `uui-button`s given a radio role put a button inside a radio.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'

/** The row: `options` as `{ value, label }`; `labelledBy` or `label` names the group. */
export function choiceButtons({
  name,
  options,
  value,
  onPick,
  disabled = false,
  label,
  labelledBy,
  compact = false,
}) {
  return html`<div
    class="choice-buttons ${compact ? 'compact' : ''}"
    role="radiogroup"
    aria-label=${label ?? nothing}
    aria-labelledby=${labelledBy ?? nothing}
  >
    ${options.map(
      (option) => html`<label class=${option.value === value ? 'chosen' : ''}>
        <input
          type="radio"
          name=${name}
          .checked=${option.value === value}
          ?disabled=${disabled}
          @change=${() => onPick(option.value)}
        /><span>${option.label}</span>
      </label>`,
    )}
  </div>`
}

export const choiceButtonStyles = css`
  .choice-buttons {
    display: inline-flex;
  }
  .choice-buttons label {
    position: relative;
    display: inline-flex;
    align-items: center;
    min-height: var(--uui-button-height, var(--uui-size-11, 33px));
    padding: 0 var(--uui-size-space-4, 12px);
    border: 1px solid var(--uui-color-border-standalone, #c2c2c2);
    background: var(--uui-color-surface, #fff);
    color: var(--uui-color-text, #000);
    font-weight: 700;
    cursor: pointer;
  }
  .choice-buttons.compact label {
    min-height: var(--uui-size-8, 24px);
    padding: 0 var(--uui-size-space-3, 9px);
  }
  .choice-buttons label + label {
    margin-left: -1px;
  }
  .choice-buttons label:first-child {
    border-radius: var(--uui-border-radius, 3px) 0 0 var(--uui-border-radius, 3px);
  }
  .choice-buttons label:last-child {
    border-radius: 0 var(--uui-border-radius, 3px) var(--uui-border-radius, 3px) 0;
  }
  .choice-buttons label.chosen {
    background: var(--uui-color-default, #1b264f);
    border-color: var(--uui-color-default, #1b264f);
    color: var(--uui-color-default-contrast, #fff);
    z-index: 1;
  }
  .choice-buttons input {
    position: absolute;
    inset: 0;
    margin: 0;
    opacity: 0;
    cursor: inherit;
  }
  .choice-buttons label:has(input:focus-visible) {
    outline: 2px solid var(--uui-color-focus, #3879ff);
    outline-offset: 2px;
    z-index: 2;
  }
  .choice-buttons label:has(input:disabled) {
    opacity: 0.6;
    cursor: default;
  }
`
