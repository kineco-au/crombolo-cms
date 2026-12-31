/** What the list of changes and a change's page look like. */
import { css } from '@umbraco-cms/backoffice/external/lit'

export const changesStyles = css`
  :host {
    display: flex;
    flex-direction: column;
    gap: 18px;
    box-sizing: border-box;
    width: 100%;
    max-width: 1040px;
    margin: 0 auto;
    padding: 24px 24px 32px;
  }
  h1 {
    margin: 0;
    font-size: 28px;
    line-height: 1.3;
    overflow-wrap: anywhere;
  }
  h2 {
    margin: 0;
    padding: 12px 20px;
    background: var(--crombolo-terracotta-tint, var(--uui-color-surface-alt));
    font-size: inherit;
    font-weight: 700;
  }
  p {
    margin: 0;
  }
  section {
    overflow: hidden;
    border: 1px solid var(--uui-color-border);
    border-radius: 14px;
    background: var(--uui-color-surface);
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li,
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 20px;
    padding: 12px 20px;
    border-top: 1px solid var(--uui-color-divider);
  }
  .words {
    display: flex;
    flex: 1 1 260px;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .name {
    display: inline-flex;
    align-items: center;
    align-self: flex-start;
    gap: 8px;
    color: var(--uui-color-text);
    font-weight: 700;
  }
  a.name {
    text-decoration: none;
  }
  a.name:is(:hover, :focus-visible) {
    text-decoration: underline;
  }
  a {
    color: var(--uui-color-interactive-emphasis);
  }
  .dot {
    flex: none;
    width: 12px;
    height: 12px;
    border-radius: 50%;
  }
  .quiet {
    color: var(--uui-color-text-alt);
  }
  time.at {
    flex: 0 0 150px;
  }
  .tag {
    flex: none;
    padding: 3px 12px;
    border-radius: 999px;
    font-size: 13px;
    font-weight: 700;
    white-space: nowrap;
  }
  .back {
    display: inline-flex;
    align-items: center;
    align-self: flex-start;
    min-height: 44px;
  }
  .wrong {
    color: var(--uui-color-danger-standalone);
    font-weight: 700;
  }
`
