/** The form's look and the two-factor step, shared by the sign-in page and the dialog. */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'

/** What went wrong, read out as it appears. */
export const refusal = (error) => (error ? html`<p id="error" role="alert">${error}</p>` : nothing)

/**
 * The code after the password. `notice` goes above the form and `after` below its button.
 */
export const codeStep = ({ busy, error, mistyped, notice = nothing, after, submit }) => html`
  <h1>Enter your code</h1>
  <p>Enter the six-digit code from your authenticator app, or one of your recovery codes.</p>
  ${notice}
  <form @submit=${submit}>
    <uui-form-layout-item>
      <uui-label for="code" slot="label">Code</uui-label>
      <uui-input id="code" label="Code" name="code" class=${mistyped ? 'mistyped' : ''} autocomplete="one-time-code" required ?disabled=${busy}></uui-input>
    </uui-form-layout-item>
    ${refusal(error)}
    <uui-button type="submit" look="primary" color="positive" .state=${busy ? 'waiting' : undefined} label="Verify"></uui-button>
    ${after}
  </form>
`

export const formStyles = css`
  uui-form-layout-item {
    margin: 0;
  }
  uui-label {
    font-size: 15px;
  }
  uui-input {
    width: 100%;
    vertical-align: bottom;
  }
  uui-input.mistyped {
    --uui-input-border-width: 2px;
    --uui-input-border-color: var(--uui-color-invalid);
  }
  uui-button[look='link'] {
    --uui-button-height: 24px;
    --uui-button-font-size: 15px;
    --uui-button-font-weight: 700;
    --uui-button-padding-top-factor: 0;
    --uui-button-padding-bottom-factor: 0;
    align-self: center;
    text-decoration: underline;
    text-underline-offset: 3px;
  }
`
