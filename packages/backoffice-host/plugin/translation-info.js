/**
 * Each language of a page on its Info tab: up to date, behind and by what, or never
 * translated, with Send for translation (story 585). Registered by `translation.js`.
 */
import { UMB_DOCUMENT_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/document'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { umbOpenModal } from '@umbraco-cms/backoffice/modal'
import { SEND_MODAL } from './translation.js'
import { markPage, readPage } from './translation-client.js'
import { languageSays, mayMark, maySend } from './translation-model.js'

export default class CromboloTranslationInfoElement extends UmbLitElement {
  static properties = {
    _status: { state: true },
    _message: { state: true },
  }

  #unique

  constructor() {
    super()
    this._status = undefined
    this._message = ''
    this.consumeContext(UMB_DOCUMENT_WORKSPACE_CONTEXT, (context) => {
      this.observe(context?.unique, (unique) => {
        if (!unique || unique === this.#unique) return
        this.#unique = unique
        this.#load()
      })
    })
  }

  async #load() {
    this._status = await readPage(this.#unique).catch(() => undefined)
  }

  async #send() {
    const sent = await umbOpenModal(this, SEND_MODAL, {
      modal: { type: 'sidebar', size: 'small' },
      data: { pages: [this.#unique] },
    }).catch(() => undefined)
    if (sent) await this.#load()
  }

  async #mark(language) {
    this._message = ''
    try {
      this._status = await markPage(this.#unique, language)
    } catch (error) {
      this._message = error.message
    }
  }

  #row(language) {
    return html`<li>
      <div>
        <strong>${language.name}</strong>
        <span>${languageSays(language)}</span>
        ${
          language.job
            ? html`<span
                >Sent for
                translation${language.job.sourceChanged ? ', and changed here since' : ''}</span
              >`
            : nothing
        }
      </div>
      ${
        mayMark(this._status, language) && !language.job
          ? html`<uui-button
              look="outline"
              compact
              label=${`Mark ${language.name} up to date`}
              @click=${() => this.#mark(language.language)}
              >Mark up to date</uui-button
            >`
          : nothing
      }
    </li>`
  }

  render() {
    if (!this._status || this._status.languages.length === 0) return nothing
    return html`<umb-workspace-info-app-layout headline="Translation">
      ${
        maySend(this._status)
          ? html`<uui-button
              slot="header-actions"
              look="secondary"
              label="Send for translation"
              @click=${() => this.#send()}></uui-button>`
          : nothing
      }
      <ul>
        ${this._status.languages.map((language) => this.#row(language))}
      </ul>
      ${this._message ? html`<p role="alert">${this._message}</p>` : nothing}
    </umb-workspace-info-app-layout>`
  }

  static styles = css`
    ul {
      list-style: none;
      margin: 0;
      padding: var(--uui-size-space-3, 9px) var(--uui-size-space-5, 18px);
    }
    li {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: var(--uui-size-space-4, 12px);
      padding: var(--uui-size-space-2, 6px) 0;
    }
    span {
      display: block;
      color: var(--uui-color-text-alt);
    }
    p {
      margin: 0;
      padding: 0 var(--uui-size-space-5, 18px) var(--uui-size-space-4, 12px);
      color: var(--uui-color-danger);
    }
  `
}

customElements.define('crombolo-translation-info', CromboloTranslationInfoElement)
