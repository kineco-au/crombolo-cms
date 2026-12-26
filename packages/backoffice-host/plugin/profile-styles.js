/** What the cards of *Your profile* share (story 870). */
import { css } from '@umbraco-cms/backoffice/external/lit'

export const profileStyles = css`
  .field {
    display: grid;
    grid-template-columns: 180px minmax(0, 1fr);
    gap: 8px 20px;
    align-items: center;
    min-height: 44px;
  }
  .field > :last-child {
    min-width: 0;
    max-width: 320px;
    overflow-wrap: anywhere;
  }
  .label {
    font-weight: 700;
  }
  uui-select,
  umb-ui-culture-input {
    display: block;
    width: 100%;
  }
  .line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 16px;
    min-height: 52px;
  }
  .line strong,
  .line span {
    display: block;
  }
  .line span {
    color: var(--uui-color-text-alt);
  }
`
