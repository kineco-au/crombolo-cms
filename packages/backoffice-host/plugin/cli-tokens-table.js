/**
 * What a person's own command-line tokens and another person's share (story 351): their box, the
 * tokens in it, and revoking one.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { callerOf, settled } from './api.js'
import { ask } from './ask.js'
import { HEADLINE, NONE, revokeQuestion, tokenLine } from './cli-tokens-words.js'

/** Calls the tokens' routes; `otherwise` is what a refusal without words says. */
export const tokensCaller = (otherwise, options = {}) =>
  callerOf('cli-tokens', { headers: { accept: undefined }, otherwise, ...options })

const revoke = tokensCaller('')

/** Asks, then revokes a token of `host`'s; false where the person did not say so. */
export async function revokeToken(host, token) {
  if (!(await ask(host, { headline: revokeQuestion(token.name), confirmLabel: 'Revoke' })))
    return false
  const { ok } = await settled(revoke(`/${token.key}`, { method: 'DELETE' }))
  if (!ok) host._error = 'That token could not be revoked.'
  return true
}

/** The box: its words, an error, what goes in its head and `above` the tokens, and each with *Revoke*. */
export const tokensBox = ({ intro, error, items, head = nothing, above = nothing, onRevoke }) => {
  const tokens = items ?? []
  return html`<uui-box headline=${HEADLINE}>
    ${head}
    ${intro ? html`<p class="muted">${intro}</p>` : nothing}
    ${error ? html`<p class="error">${error}</p>` : nothing}
    ${above}
    ${
      tokens.length === 0
        ? html`<p>${NONE}</p>`
        : html`<ul>
            ${tokens.map(
              (token) => html`<li>
                <div>
                  <strong>${token.name}</strong>
                  <small>${tokenLine(token)}</small>
                </div>
                <uui-button look="secondary" color="danger" label="Revoke" @click=${() => onRevoke(token)}></uui-button>
              </li>`,
            )}
          </ul>`
    }
  </uui-box>`
}

export const tokensStyles = css`
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  li {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--uui-size-space-4);
    padding: var(--uui-size-space-3) 0;
    border-bottom: 1px solid var(--uui-color-divider);
  }
  li div {
    display: flex;
    flex-direction: column;
  }
  small,
  .muted {
    color: var(--uui-color-text-alt);
  }
  .error {
    color: var(--uui-color-danger-standalone);
  }
`
