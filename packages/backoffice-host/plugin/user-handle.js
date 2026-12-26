/**
 * What a person is mentioned by, in a box on the Users screens (story 869). The screen's *Save* saves
 * it; where the site's people are managed elsewhere the screen has none, so the box has its own.
 * Nothing for a service account.
 */
import { umbExtensionsRegistry } from '@umbraco-cms/backoffice/extension-registry'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import './handle-field.js'
import { draftOf, keepDraft } from './user-handle-draft.js'

class CromboloUserHandleElement extends UmbLitElement {
  static properties = {
    user: { type: String },
    /** The screen's workspace. */
    workspace: { attribute: false },
    _saving: { state: true },
    _saves: { state: true },
  }

  constructor() {
    super()
    this._saves = true
    this.observe(umbExtensionsRegistry.byAlias('Umb.WorkspaceAction.User.Save'), (save) => {
      this._saves = save !== undefined
    })
  }

  get #field() {
    return this.renderRoot.querySelector('crombolo-handle-field')
  }

  #changed(field) {
    this.hidden = !field.known
    this._saving = undefined
    if (this.workspace)
      keepDraft(
        this.workspace,
        field.changed ? { typed: field._typed, save: () => field.save() } : undefined,
      )
    this.requestUpdate()
  }

  async #save() {
    this._saving = 'waiting'
    const failed = await this.#field.save().then(
      () => false,
      () => true,
    )
    await this.updateComplete
    this._saving = failed ? 'failed' : 'success'
  }

  render() {
    if (!this.user) return nothing
    const field = this.hasUpdated ? this.#field : undefined
    return html`<uui-box headline="Handle">
      <div>
        <crombolo-handle-field
          .user=${this.user}
          .typed=${draftOf(this.workspace)?.typed}
          @handle=${(event) => this.#changed(event.target)}
        ></crombolo-handle-field>
        ${
          field?.mayChange && !this._saves
            ? html`<uui-button
                look="secondary"
                label="Save handle"
                .state=${this._saving}
                ?disabled=${!field.changed || field.problem !== ''}
                @click=${this.#save}
              >Save</uui-button>`
            : nothing
        }
      </div>
    </uui-box>`
  }

  static styles = css`
    :host { display: block; }
    :host([hidden]) { display: none; }
    div { display: flex; align-items: flex-start; gap: var(--uui-size-space-3); }
    crombolo-handle-field { flex: 1; min-width: 0; }
  `
}

customElements.define('crombolo-user-handle', CromboloUserHandleElement)
