/** Settings → Search, Synonyms (story 596): the words that mean the same in site search. */
import { umbExtensionsRegistry } from '@umbraco-cms/backoffice/extension-registry'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { UmbModalToken, umbOpenModal } from '@umbraco-cms/backoffice/modal'
import { editButton, SETTINGS_FILES } from './main-own-screens.js'
import { howMainStands } from './main-read-only.js'
import { readSynonyms } from './synonyms-client.js'
import { cultureSays, groupFor, noSynonyms, shown, synonymsNotice } from './synonyms-model.js'

const MODAL = 'Crombolo.Modal.Synonyms'
const SYNONYMS_MODAL = new UmbModalToken(MODAL, { modal: { type: 'dialog' } })

/**
 * Once the address has settled: the client closes every dialog as a navigation ends, and
 * each router in the page ends its own.
 */
const navigated = () =>
  new Promise((resolve) => {
    let quiet
    const wait = () => {
      clearTimeout(quiet)
      quiet = setTimeout(() => {
        window.removeEventListener('navigationsuccess', wait)
        resolve()
      }, 150)
    }
    window.addEventListener('navigationsuccess', wait)
    wait()
  })

export default class CromboloSynonymsElement extends UmbLitElement {
  static properties = {
    _found: { state: true },
    _main: { state: true },
    _text: { state: true },
    _message: { state: true },
  }

  constructor() {
    super()
    this._text = ''
    if (!umbExtensionsRegistry.isRegistered(MODAL))
      umbExtensionsRegistry.register({
        type: 'modal',
        alias: MODAL,
        name: 'Crombolo Synonyms Dialog',
        element: () => import('./synonyms-modal.js'),
      })
  }

  async connectedCallback() {
    super.connectedCallback()
    await this.#load()
    this.#openAsked()
  }

  async #load() {
    try {
      const [found, main] = await Promise.all([readSynonyms(), howMainStands()])
      this._main = main
      this._found = found
      this._message = undefined
    } catch (error) {
      this._message = error.message
    }
  }

  /** The phrase Insights sent someone here with, once. */
  async #openAsked() {
    const asked = new URLSearchParams(window.location.search)
    const phrase = asked.get('phrase')
    // Kept in the address in Main, so the workspace chosen there opens at it.
    if (!phrase || !this._found?.takes || this._main.readOnly) return
    window.history.replaceState(window.history.state, '', window.location.pathname)
    if (this._found.locked) return
    await navigated()
    if (this.isConnected) this.#open(groupFor(phrase, asked.get('culture'), this._found))
  }

  async #open(group) {
    const { items: groups, languages } = this._found
    const saved = await umbOpenModal(this, SYNONYMS_MODAL, {
      data: { group, groups, languages },
    }).then(
      () => true,
      () => false,
    )
    if (saved) await this.#load()
  }

  get #fixed() {
    return this._found.locked || this._main.readOnly
  }

  #rows(groups) {
    return html`<uui-table aria-label="Synonyms">
      <uui-table-head>
        <uui-table-head-cell>Words</uui-table-head-cell>
        <uui-table-head-cell>Language</uui-table-head-cell>
        ${this.#fixed ? nothing : html`<uui-table-head-cell></uui-table-head-cell>`}
      </uui-table-head>
      ${groups.map(
        (group) => html`<uui-table-row>
          <uui-table-cell
            ><span class="words"
              >${group.words.map((word) => html`<span class="word">${word}</span>`)}</span
            ></uui-table-cell
          >
          <uui-table-cell>${cultureSays(group.culture)}</uui-table-cell>
          ${
            this.#fixed
              ? nothing
              : html`<uui-table-cell class="edit"
                  ><uui-button
                    look="default"
                    label=${`Edit ${group.words.join(', ')}`}
                    @click=${() => this.#open(group)}
                    >Edit</uui-button
                  ></uui-table-cell
                >`
          }
        </uui-table-row>`,
      )}
    </uui-table>`
  }

  render() {
    if (!this._found)
      return this._message
        ? html`<uui-box><p role="alert">${this._message}</p></uui-box>`
        : html`<uui-loader></uui-loader>`
    if (!this._found.takes) return nothing
    const { items, locked } = this._found
    const groups = shown(items, this._text)
    const notice = synonymsNotice(this._found)
    return html`${
      notice
        ? html`<p class="notice" role="status">
              <uui-icon name=${notice.icon}></uui-icon>${notice.text}
            </p>`
        : nothing
    }
      <uui-box headline="Words that mean the same">
        <div slot="header-actions" class="actions">
          ${
            items.length > 0
              ? html`<uui-input
                  type="search"
                  label="Filter"
                  placeholder="Filter"
                  .value=${this._text}
                  @input=${(event) => {
                    this._text = event.target.value
                  }}
                ></uui-input>`
              : nothing
          }
          ${
            locked
              ? nothing
              : this._main.readOnly
                ? editButton(this._main, {
                    kind: 'settings',
                    item: SETTINGS_FILES.synonyms,
                    named: 'Synonyms',
                    placement: 'bottom-end',
                  })
                : html`<uui-button
                  look="primary"
                  label="Add synonyms"
                  @click=${() => this.#open({ words: [], culture: null })}
                ></uui-button>`
          }
        </div>
        ${this._message ? html`<p role="alert">${this._message}</p>` : nothing}
        ${groups.length > 0 ? this.#rows(groups) : html`<p>${noSynonyms(items)}</p>`}
      </uui-box>`
  }

  static styles = css`
    :host {
      display: block;
      padding: var(--uui-size-layout-1);
    }
    .notice {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-3);
      margin: 0 0 var(--uui-size-space-5);
      padding: var(--uui-size-space-4) var(--uui-size-space-5);
      border: 1px solid var(--uui-color-warning-standalone);
      border-radius: var(--uui-border-radius);
      font-weight: 700;
    }
    .actions,
    .words {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--uui-size-space-2);
    }
    .word {
      padding: var(--uui-size-space-1) var(--uui-size-space-4);
      border-radius: var(--uui-size-5);
      background: var(--uui-color-surface-alt);
      font-weight: 700;
    }
    .edit {
      text-align: right;
    }
  `
}

customElements.define('crombolo-synonyms', CromboloSynonymsElement)
