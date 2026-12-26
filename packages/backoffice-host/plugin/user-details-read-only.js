/**
 * A person's details where the person signed in may not change how they sign in (story 857):
 * Umbraco's own boxes, with the e-mail address and user name to read only.
 * Registered by `user-sign-in.js`.
 */
import { umbExtensionsRegistry } from '@umbraco-cms/backoffice/extension-registry'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { UMB_USER_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/user'

// Umbraco's boxes are defined by the view this stands in for.
umbExtensionsRegistry.getByAlias('Umb.WorkspaceView.User.Details')?.element?.()

export class CromboloUserDetailsReadOnlyElement extends UmbLitElement {
  static properties = {
    _user: { state: true },
    _usernameIsEmail: { state: true },
  }

  #workspace

  constructor() {
    super()
    this._usernameIsEmail = true
    this.consumeContext(UMB_USER_WORKSPACE_CONTEXT, (workspace) => {
      this.#workspace = workspace
      this.observe(workspace?.data, (user) => {
        this._user = user
      })
      this.observe(workspace?.configRepository.part('usernameIsEmail'), (is) => {
        this._usernameIsEmail = is ?? true
      })
    })
  }

  #readOnly(label, value, description = '') {
    return html`<umb-property-layout label=${label} description=${description}>
      <uui-input slot="editor" label=${label} .value=${value ?? ''} readonly></uui-input>
    </umb-property-layout>`
  }

  render() {
    if (!this._user) return nothing
    const language = this.localize.term('user_language')
    return html`<div id="main">
      <umb-stack>
        <uui-box headline=${this.localize.term('user_profile')}>
          ${this.#readOnly(
            this.localize.term('general_email'),
            this._user.email,
            "They have access you don't, so only an administrator can change how they sign in.",
          )}
          ${
            this._usernameIsEmail
              ? nothing
              : this.#readOnly(this.localize.term('user_loginname'), this._user.userName)
          }
          <umb-property-layout
            label=${language}
            description=${this.localize.term('user_languageHelp')}
          >
            <umb-ui-culture-input
              slot="editor"
              name="language"
              label=${language}
              value=${this._user.languageIsoCode ?? ''}
              @change=${(event) =>
                this.#workspace?.updateProperty('languageIsoCode', event.target.value)}
            ></umb-ui-culture-input>
          </umb-property-layout>
        </uui-box>
        <umb-user-workspace-assign-access></umb-user-workspace-assign-access>
        <umb-user-workspace-access></umb-user-workspace-access>
      </umb-stack>
      <umb-stack look="compact">
        <umb-user-workspace-avatar></umb-user-workspace-avatar>
        <umb-user-workspace-info></umb-user-workspace-info>
      </umb-stack>
    </div>`
  }

  static styles = css`
    :host {
      display: block;
      height: 100%;
    }

    #main {
      display: grid;
      grid-template-columns: 1fr 350px;
      gap: var(--uui-size-layout-1);
      padding: var(--uui-size-layout-1);
    }

    uui-input {
      width: 100%;
    }
  `
}

customElements.define('crombolo-user-details-read-only', CromboloUserDetailsReadOnlyElement)

export { CromboloUserDetailsReadOnlyElement as element }
