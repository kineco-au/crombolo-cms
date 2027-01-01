/** How *Scheduling* looks, and the sections beside it (stories 1116 and 1138). */
import { css } from '@umbraco-cms/backoffice/external/lit'

export const schedulingStyles = css`
  :host {
    display: block;
    scroll-margin-top: var(--uui-size-space-5);
  }
  crombolo-notifications {
    margin-top: 18px;
  }
  section {
    overflow: hidden;
    border: 1px solid var(--uui-color-border);
    border-radius: 14px;
    background: var(--uui-color-surface);
  }
  h2 {
    margin: 0;
    padding: 12px 20px;
    background: var(--crombolo-terracotta-tint, var(--uui-color-surface-alt));
    font-size: inherit;
    font-weight: 700;
  }
  h3 {
    margin: 0;
    font-size: inherit;
    font-weight: 700;
  }
  p,
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  crombolo-callout ul {
    padding-left: 1.2em;
    list-style: disc;
  }
  crombolo-callout {
    padding: 12px 20px;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 20px;
    padding: 12px 20px;
    border-top: 1px solid var(--uui-color-divider);
  }
  .row.top {
    align-items: flex-start;
  }
  .row.ends {
    justify-content: flex-end;
    gap: 10px;
  }
  .row > .name {
    flex: 0 0 190px;
  }
  .name {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .also {
    display: block;
  }
  .quiet {
    color: var(--uui-color-text-alt);
  }
  .stands {
    display: flex;
    flex: 1 1 260px;
    flex-direction: column;
    gap: 2px;
  }
  .block {
    display: grid;
    gap: 10px;
    padding: 12px 20px;
    border-top: 1px solid var(--uui-color-divider);
  }
  .block ul,
  .field {
    display: grid;
    gap: 10px;
  }
  .card {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px 16px;
    border: 1px solid var(--uui-color-border);
    border-radius: 8px;
  }
  .card.tick {
    flex-direction: row;
    align-items: flex-start;
  }
  .card.line {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
  }
  .sides {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
    gap: 10px;
  }
  .side {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    padding: 12px 14px;
    border: 1px solid var(--uui-color-border);
    border-radius: 8px;
  }
  .choice {
    cursor: pointer;
  }
  .choice:has(input:checked) {
    border-color: var(--uui-color-positive);
    box-shadow: inset 0 0 0 1px var(--uui-color-positive);
  }
  .value,
  pre {
    max-height: 12rem;
    max-width: 100%;
    margin: 0;
    overflow: auto;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }
  fieldset {
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  .when {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 24px;
  }
  .pick {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    cursor: pointer;
  }
  .time {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .asked {
    flex: 1 1 300px;
  }
  .asked li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 4px 16px;
  }
  textarea,
  .time input {
    box-sizing: border-box;
    min-height: 44px;
    padding: 8px 11px;
    border: 1px solid var(--uui-color-border-standalone);
    border-radius: 8px;
    background: var(--uui-color-surface);
    color: inherit;
    font: inherit;
  }
  textarea {
    flex: 1 1 300px;
  }
  input:is([type='radio'], [type='checkbox']) {
    flex: none;
    width: 20px;
    height: 20px;
    margin: 0;
    accent-color: var(--uui-color-positive);
  }
  .warning,
  .warned {
    padding: 10px 14px;
    border-radius: 8px;
    background: #fdf1d6;
    color: #5c4600;
  }
  .waits {
    padding: 12px 20px;
    margin: 0;
  }
  .wrong {
    padding: 12px 20px;
    color: var(--uui-color-danger-standalone);
    font-weight: 700;
  }
  .unseen {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
`
