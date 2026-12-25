/**
 * Another person's command-line tokens (story 351), as a view on their user
 * screen: an administrator sees them and revokes any. Shown only while the
 * site takes tokens; the endpoint refuses anyone but an administrator.
 */

import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { UMB_USER_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/user'
import { settled } from './api.js'
import { revokeToken, tokensBox, tokensCaller, tokensStyles } from './cli-tokens-table.js'
import { HEADLINE, OTHERS_INTRO } from './cli-tokens-words.js'

const readTokens = tokensCaller('Could not load the tokens.')

export default class CromboloCliTokensUserElement extends UmbLitElement {
  static properties = { _state: { state: true }, _error: { state: true } }

  #user = undefined

  constructor() {
    super()
    this._state = undefined
    this._error = ''
    this.consumeContext(UMB_USER_WORKSPACE_CONTEXT, (context) => {
      if (!context) return
      this.observe(context.unique, (unique) => {
        this.#user = unique ?? undefined
        if (this.#user) this.#load()
      })
    })
  }

  async #load() {
    try {
      const { ok, message, body } = await settled(
        readTokens(`?user=${encodeURIComponent(this.#user)}`),
      )
      this._state = ok ? body : { enabled: true, items: [] }
      this._error = ok ? '' : message
    } catch {
      this._error = 'Could not load the tokens.'
    }
  }

  async #revoke(token) {
    if (await revokeToken(this, token)) await this.#load()
  }

  render() {
    if (!this._state) return nothing
    if (!this._state.enabled)
      return html`<uui-box headline=${HEADLINE}><p>This site does not take command-line tokens.</p></uui-box>`
    return tokensBox({
      intro: OTHERS_INTRO,
      error: this._error,
      items: this._state.items,
      onRevoke: (token) => this.#revoke(token),
    })
  }

  static styles = [
    tokensStyles,
    css`
      :host {
        display: block;
        padding: var(--uui-size-layout-1);
      }
    `,
  ]
}

customElements.define('crombolo-cli-tokens-user', CromboloCliTokensUserElement)
