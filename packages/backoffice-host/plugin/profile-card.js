/**
 * The first card of *Your profile* (story 870): the person's picture, name, e-mail address and
 * language, and what extensions add to do (`currentUserAction`). The picture and the language are
 * kept by *Save*, and leaving before it asks first.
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
import '@umbraco-cms/backoffice/user'
import {
  changes,
  isExtensionAction,
  isUnsaved,
  leavesProfile,
  pictureUrls,
} from './profile-model.js'
import { profileStyles } from './profile-styles.js'

export default class CromboloProfileCardElement extends UmbLitElement {
  static properties = {
    _person: { state: true },
    _draft: { state: true },
    _saving: { state: true },
    _accept: { state: true },
  }

  #repository = new UmbCurrentUserRepository(this)
  #files = new UmbTemporaryFileConfigRepository(this)
  #mayLeave = false

  constructor() {
    super()
    this._draft = {}
    this._accept = 'image/*'
    this.consumeContext(UMB_CURRENT_USER_CONTEXT, (context) => {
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
    window.addEventListener('willchangestate', this.#onLeave)
    window.addEventListener('beforeunload', this.#onUnload)
  }

  disconnectedCallback() {
    window.removeEventListener('willchangestate', this.#onLeave)
    window.removeEventListener('beforeunload', this.#onUnload)
    this.#forgetPicture()
    super.disconnectedCallback()
  }

  #unsaved = () => isUnsaved(changes(this._draft, this._person))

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

  #forgetPicture() {
    if (this._draft.preview) URL.revokeObjectURL(this._draft.preview)
  }

  #choose(event) {
    const [file] = event.target.files
    event.target.value = ''
    if (!file) return
    this.#forgetPicture()
    const { language } = this._draft
    this._draft = { language, file, preview: URL.createObjectURL(file) }
  }

  #remove() {
    this.#forgetPicture()
    this._draft = { language: this._draft.language, removed: true }
  }

  async #save() {
    const { picture, language } = changes(this._draft, this._person)
    this._saving = 'waiting'
    const failed = []
    if (picture) {
      const { error } = await (picture === 'set'
        ? this.#repository.uploadAvatar(this._draft.file)
        : this.#repository.deleteAvatar())
      if (error) failed.push(error)
      else {
        this.#forgetPicture()
        this._draft = { language: this._draft.language }
      }
    }
    if (language) {
      const { error } = await this.#repository.updateProfile(language)
      if (error) failed.push(error)
    }
    this._saving = failed.length ? 'failed' : 'success'
  }

  #pictures() {
    const { preview, removed } = this._draft
    if (removed) return []
    return pictureUrls(preview ? [preview] : this._person.avatarUrls)
  }

  render() {
    const person = this._person
    if (!person) return nothing
    const pictures = this.#pictures()
    return html`<uui-box>
      <div class="card">
        <div class="picture">
          <umb-user-avatar .name=${person.name} .imgUrls=${pictures}></umb-user-avatar>
          <input type="file" hidden accept=${this._accept} @change=${this.#choose} />
          <uui-button
            look="secondary"
            label="Change picture"
            @click=${() => this.renderRoot.querySelector('input').click()}
          ></uui-button>
          ${
            pictures.length > 0
              ? html`<button type="button" class="link" @click=${this.#remove}>Remove picture</button>`
              : nothing
          }
        </div>
        <div class="about">
          <div class="field"><span class="label">Name</span><div>${person.name}</div></div>
          <div class="field"><span class="label">E-mail</span><div>${person.email}</div></div>
          <div class="field">
            <span class="label">Language</span>
            <umb-ui-culture-input
              label="Language"
              .value=${this._draft.language ?? person.languageIsoCode}
              @change=${(event) => {
                this._draft = { ...this._draft, language: event.target.value }
              }}
            ></umb-ui-culture-input>
          </div>
          <div class="actions">
            <uui-button
              look="primary"
              color="positive"
              label="Save"
              .state=${this._saving}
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
      umb-user-avatar {
        font-size: 62px;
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
