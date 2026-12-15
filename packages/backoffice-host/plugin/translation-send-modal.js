/**
 * Send for translation (story 585): what to send, where nothing was chosen before, the
 * languages, and whether every text goes. Answers once something was sent.
 */
import '@umbraco-cms/backoffice/document'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbModalBaseElement } from '@umbraco-cms/backoffice/modal'
import { actionButtons } from './dialog-actions.js'
import { readJobs, sendJobs } from './translation-client.js'
import { orderFrom, skippedLines } from './translation-model.js'

export default class CromboloTranslationSendElement extends UmbModalBaseElement {
  static properties = {
    _languages: { state: true },
    _to: { state: true },
    _pages: { state: true },
    _descendants: { state: true },
    _allDictionary: { state: true },
    _all: { state: true },
    _busy: { state: true },
    _message: { state: true },
    _sent: { state: true },
  }

  constructor() {
    super()
    this._languages = undefined
    this._to = []
    this._pages = []
    this._descendants = false
    this._allDictionary = false
    this._all = false
    this._busy = false
    this._message = ''
    this._sent = undefined
  }

  connectedCallback() {
    super.connectedCallback()
    readJobs().then(
      ({ languages }) => {
        this._languages = languages.filter((language) => language.mayEdit)
        if (this._languages.length === 1) this._to = [this._languages[0].isoCode]
      },
      (error) => {
        this._message = error.message
      },
    )
  }

  get #chosen() {
    return Boolean(this.data?.pages || this.data?.dictionary)
  }

  get #order() {
    return orderFrom({
      pages: this.data?.pages ?? this._pages,
      dictionary: this.data?.dictionary ?? [],
      allDictionary: this._allDictionary,
      descendants: this._descendants,
      to: this._to,
      all: this._all,
    })
  }

  async #send() {
    this._busy = true
    this._message = ''
    try {
      const sent = await sendJobs(this.#order)
      if (sent.skipped.length > 0) this._sent = sent
      else this.#finish()
    } catch (error) {
      this._message = error.message
    } finally {
      this._busy = false
    }
  }

  #finish() {
    this.value = { sent: true }
    this._submitModal()
  }

  #check(label, checked, change) {
    return html`<uui-checkbox
      label=${label}
      ?checked=${checked}
      @change=${(event) => change(event.target.checked)}
      >${label}</uui-checkbox
    >`
  }

  #form() {
    if (!this._languages) return this._message ? nothing : html`<uui-loader></uui-loader>`
    if (this._languages.length === 0) return html`<p>You do not work in another language.</p>`
    const pages = this.#chosen ? this.data.pages : this._pages
    return html`
      ${
        this.#chosen
          ? nothing
          : html`<uui-box headline="Pages">
              <umb-input-document
                .selection=${this._pages}
                @change=${(event) => {
                  this._pages = [...(event.target.selection ?? [])]
                }}></umb-input-document>
            </uui-box>`
      }
      <uui-box headline="Languages">
        ${this._languages.map((language) =>
          this.#check(language.name, this._to.includes(language.isoCode), (on) => {
            this._to = on
              ? [...this._to, language.isoCode]
              : this._to.filter((iso) => iso !== language.isoCode)
          }),
        )}
      </uui-box>
      <uui-box headline="What to send">
        ${
          pages?.length
            ? this.#check('Include the pages below', this._descendants, (on) => {
                this._descendants = on
              })
            : nothing
        }
        ${
          this.#chosen
            ? nothing
            : this.#check('The whole dictionary', this._allDictionary, (on) => {
                this._allDictionary = on
              })
        }
        ${this.#check('Text that is already up to date too', this._all, (on) => {
          this._all = on
        })}
      </uui-box>
    `
  }

  render() {
    return html`<umb-body-layout headline="Send for translation">
      ${
        this._sent
          ? html`<uui-box headline="Not sent">
              <ul>
                ${skippedLines(this._sent.skipped).map((line) => html`<li>${line}</li>`)}
              </ul>
            </uui-box>`
          : this.#form()
      }
      ${this._message ? html`<p class="problem" role="alert">${this._message}</p>` : nothing}
      ${
        this._sent
          ? actionButtons({ kind: 'secondary', label: 'Close', onClick: () => this.#finish() })
          : actionButtons(
              { kind: 'secondary', label: 'Cancel', onClick: () => this._rejectModal() },
              {
                kind: 'primary',
                label: 'Send',
                disabled: this._busy || !this.#order,
                onClick: () => this.#send(),
              },
            )
      }
    </umb-body-layout>`
  }

  static styles = css`
    uui-box {
      margin-bottom: var(--uui-size-space-5, 18px);
    }
    uui-checkbox {
      display: block;
      padding: var(--uui-size-space-2, 6px) 0;
    }
    ul {
      margin: 0;
      padding-left: var(--uui-size-space-5, 18px);
    }
    .problem {
      color: var(--uui-color-danger);
    }
  `
}

customElements.define('crombolo-translation-send', CromboloTranslationSendElement)
