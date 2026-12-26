/**
 * The first card of *Your profile* (story 870): the person's picture, name, e-mail address,
 * handle (story 869) and language, and what extensions add to do (`currentUserAction`). A picture
 * is kept as it is chosen (story 868), the handle and language by *Save*, and leaving before it asks first.
 */
import {
  UMB_CURRENT_USER_CONTEXT,
  UmbCurrentUserRepository,
} from '@umbraco-cms/backoffice/current-user'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import '@umbraco-cms/backoffice/localization'
import { UMB_DISCARD_CHANGES_MODAL, umbOpenModal } from '@umbraco-cms/backoffice/modal'
import { UmbTemporaryFileConfigRepository } from '@umbraco-cms/backoffice/temporary-file'
import { callerOf } from './api.js'
import './handle-field.js'
import './person.js'
import { fitPicture } from './picture-dialog.js'
import { isExtensionAction, leavesProfile, newLanguage } from './profile-model.js'
import { profileStyles } from './profile-styles.js'

const myPicture = callerOf('my-picture')

export default class CromboloProfileCardElement extends UmbLitElement {
  static properties = {
    _person: { state: true },
    _language: { state: true },
    _picture: { state: true },
    _busy: { state: true },
    _said: { state: true },
    _saving: { state: true },
    _blocked: { state: true },
    _accept: { state: true },
  }

  #repository = new UmbCurrentUserRepository(this)
  #files = new UmbTemporaryFileConfigRepository(this)
  #mayLeave = false
  #context

  constructor() {
    super()
    this._accept = 'image/*'
    this.consumeContext(UMB_CURRENT_USER_CONTEXT, (context) => {
      this.#context = context
      this.observe(
        context?.currentUser,
        (person) => {
          this._person = person
        },
        'crombolo-profile-person',
      )
    })
    this.observe(this.#files.part('imageFileTypes'), (types) => {
      this._accept = types?.length ? types.map((type) => `.${type}`).join(',') : 'image/*'
    })
  }

  connectedCallback() {
    super.connectedCallback()
    void this.#readPicture()
    window.addEventListener('willchangestate', this.#onLeave)
    window.addEventListener('beforeunload', this.#onUnload)
  }

  disconnectedCallback() {
    window.removeEventListener('willchangestate', this.#onLeave)
    window.removeEventListener('beforeunload', this.#onUnload)
    super.disconnectedCallback()
  }

  get #handle() {
    return this.renderRoot.querySelector('crombolo-handle-field')
  }

  #unsaved = () =>
    newLanguage(this._language, this._person) !== undefined || this.#handle?.changed === true

  #onUnload = (event) => {
    if (this.#unsaved()) event.preventDefault()
  }

  #onLeave = async (event) => {
    const { url } = event.detail
    if (this.#mayLeave || !this.#unsaved() || !leavesProfile(url, document.baseURI)) return
    event.preventDefault()
    try {
      await umbOpenModal(this, UMB_DISCARD_CHANGES_MODAL)
    } catch {
      return
    }
    this.#mayLeave = true
    history.pushState(null, '', url)
  }

  /** Theirs as it is kept, and the picture of a service they signed in with. */
  async #readPicture() {
    this._picture = await myPicture().catch(() => undefined)
  }

  #choose(event) {
    const [file] = event.target.files
    event.target.value = ''
    if (!file) return
    this._said = ''
    fitPicture({
      file,
      accept: this._accept,
      save: async (square) => {
        const { error } = await this.#repository.uploadAvatar(square)
        if (error) throw new Error(error.message || 'The picture was not saved.')
        await this.#changed()
      },
    })
  }

  async #changed() {
    await Promise.all([this.#readPicture(), this.#context?.load()])
  }

  async #does(change) {
    this._busy = true
    this._said = ''
    try {
      await change()
      await this.#changed()
    } catch (error) {
      this._said = error.message
    } finally {
      this._busy = false
    }
  }

  #remove = () =>
    this.#does(async () => {
      const { error } = await this.#repository.deleteAvatar()
      if (error) throw new Error(error.message || 'The picture was not removed.')
    })

  #useService = () => this.#does(() => myPicture('/service', { method: 'POST' }))

  async #save() {
    const language = newLanguage(this._language, this._person)
    this._saving = 'waiting'
    try {
      await this.#handle?.save()
      const { error } = language ? await this.#repository.updateProfile(language) : {}
      this._saving = error ? 'failed' : 'success'
    } catch {
      this._saving = 'failed'
    }
  }

  render() {
    const person = this._person
    if (!person) return nothing
    const picture = (this._picture?.avatarUrls ?? person.avatarUrls)?.at(-1)
    const service = this._picture?.service
    return html`<uui-box>
      <div class="card">
        <div class="picture">
          <crombolo-person
            alone
            size="128"
            .name=${person.name}
            .picture=${picture}
          ></crombolo-person>
          <input type="file" hidden accept=${this._accept} @change=${this.#choose} />
          <uui-button
            look="secondary"
            label="Change picture"
            ?disabled=${this._busy}
            @click=${() => this.renderRoot.querySelector('input').click()}
          ></uui-button>
          ${
            picture
              ? html`<button type="button" class="link" ?disabled=${this._busy} @click=${this.#remove}>
                  Remove picture
                </button>`
              : nothing
          }
          ${
            service && !service.used
              ? html`<button type="button" class="link" ?disabled=${this._busy} @click=${this.#useService}>
                  Use my ${service.name} picture
                </button>`
              : nothing
          }
          ${this._said ? html`<p role="alert">${this._said}</p>` : nothing}
        </div>
        <div class="about">
          <div class="field"><span class="label">Name</span><div>${person.name}</div></div>
          <div class="field"><span class="label">E-mail</span><div>${person.email}</div></div>
          <div class="field">
            <span class="label">Handle</span>
            <crombolo-handle-field
              @handle=${() => {
                this._blocked = this.#handle.problem !== ''
              }}
            ></crombolo-handle-field>
          </div>
          <div class="field">
            <span class="label">Language</span>
            <umb-ui-culture-input
              label="Language"
              .value=${this._language ?? person.languageIsoCode}
              @change=${(event) => {
                this._language = event.target.value
              }}
            ></umb-ui-culture-input>
          </div>
          <div class="actions">
            <uui-button
              look="primary"
              color="positive"
              label="Save"
              .state=${this._saving}
              ?disabled=${this._blocked}
              @click=${this.#save}
            ></uui-button>
            <umb-extension-with-api-slot
              type="currentUserAction"
              .filter=${isExtensionAction}
            ></umb-extension-with-api-slot>
          </div>
        </div>
      </div>
    </uui-box>`
  }

  static styles = [
    profileStyles,
    css`
      .card {
        display: flex;
        flex-wrap: wrap;
        gap: 28px;
        padding: 4px;
      }
      .picture {
        flex: 0 0 170px;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 12px;
      }
      .picture p {
        margin: 0;
        color: var(--uui-color-danger-standalone);
        text-align: center;
      }
      .about {
        flex: 1 1 300px;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .actions,
      umb-extension-with-api-slot {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
      }
      .link {
        min-height: 44px;
        padding: 0;
        border: 0;
        background: none;
        color: var(--uui-color-interactive-emphasis);
        font: inherit;
        text-decoration: underline;
        cursor: pointer;
      }
      .link:focus-visible {
        outline: 2px solid var(--uui-color-focus);
        outline-offset: 2px;
      }
    `,
  ]
}

customElements.define('crombolo-profile-card', CromboloProfileCardElement)
