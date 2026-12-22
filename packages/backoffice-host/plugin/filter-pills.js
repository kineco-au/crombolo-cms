/**
 * The back office's filter buttons: a row of pills, each pressed or not, with a count beside
 * its label (stories 667 and 734).
 */
import { css } from '@umbraco-cms/backoffice/external/lit'

export const filterPillStyles = css`
  .filters {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding: 0 4px 8px;
  }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 36px;
    padding: 0 12px;
    border: 1px solid var(--uui-color-border-standalone, #d9c8bb);
    border-radius: 999px;
    background: var(--uui-color-surface, #fff);
    color: inherit;
    font: inherit;
    font-size: 14px;
    cursor: pointer;
  }
  .pill[aria-pressed='true'] {
    background: var(--uui-color-selected, #a03d22);
    border-color: var(--uui-color-selected, #a03d22);
    color: var(--uui-color-selected-contrast, #fff);
    font-weight: 700;
  }
  .count {
    font-size: 12px;
  }
`
