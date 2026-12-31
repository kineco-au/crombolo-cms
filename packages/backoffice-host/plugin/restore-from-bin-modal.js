/** Story 1154: *Restore* on an item in the recycle bin: where to, what comes back and who will see it. */
import { UMB_DOCUMENT_PICKER_MODAL } from '@umbraco-cms/backoffice/document'
import { UMB_ELEMENT_FOLDER_PICKER_MODAL } from '@umbraco-cms/backoffice/element'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UMB_MEDIA_TREE_PICKER_MODAL } from '@umbraco-cms/backoffice/media'
import { UmbModalBaseElement, umbOpenModal } from '@umbraco-cms/backoffice/modal'
import { actionButtons } from './dialog-actions.js'
import { binApi } from './recycle-bin-client.js'
import { placeSays, restoreAsk, BIN_WORDS as WORDS } from './recycle-bin-list-model.js'
import './recycle-bin-parts.js'

const PICKERS = {
  content: UMB_DOCUMENT_PICKER_MODAL,
  media: UMB_MEDIA_TREE_PICKER_MODAL,
  library: UMB_ELEMENT_FOLDER_PICKER_MODAL,
}

export default class CromboloRestoreFromBinModalElement extends UmbModalBaseElement {
  static properties = {
    _plan: { state: true },
    _there: { state: true },
    _elsewhere: { state: true },
    _busy: { state: true },
    _says: { state: true },
  }

  #reads = 0

  constructor() {
    super()
    this._elsewhere = false
    this._busy = false
    this._says = ''
  }

  connectedCallback() {
    super.connectedCallback()
    this.#read(async () => {
      this._plan = await binApi.plan(this.data.item.key)
      this._elsewhere = !this._plan.back.may
    })
  }

  async #read(reading) {
    const read = ++this.#reads
    this._says = ''
    try {
      await reading(() => read === this.#reads)
    } catch (error) {
      if (read === this.#reads) this._says = error.message
    }
  }

  async #choose() {
    const { item } = this.data
    const picked = await umbOpenModal(this, PICKERS[item.kind], {
      data: { multiple: false },
    }).catch(() => undefined)
    if (!picked || picked.selection.length === 0) return
    const [to] = picked.selection
    await this.#read(async (latest) => {
      const plan = await binApi.plan(item.key, to)
      if (latest()) this._there = { to: to ?? null, plan }
    })
  }

  /** Where it goes as it is answered now; undefined until a place is named. */
  get #going() {
    if (this._elsewhere)
      return this._there && { to: this._there.to, names: this._there.plan.to?.names ?? [] }
    const { back } = this._plan ?? {}
    return back?.may ? { to: back.key, names: back.names } : undefined
  }

  async #restore() {
    const going = this.#going
    if (!going) return
    this._busy = true
    this._says = ''
    try {
      const { change } = await binApi.restore(
        this.data.item,
        this._elsewhere ? going.to : undefined,
      )
      this.value = { ...going, change: change?.id }
      this._submitModal()
    } catch (error) {
      this._says = error.message
    } finally {
      this._busy = false
    }
  }

  #radio(label, elsewhere) {
    return html`<label>
      <input
        type="radio"
        name="where"
        .checked=${this._elsewhere === elsewhere}
        @change=${() => {
          this._elsewhere = elsewhere
        }}
      />
      ${label}
    </label>`
  }

  #place() {
    const says = this._there ? placeSays(this._there.plan.to?.names ?? []) : WORDS.choose
    return html`<div class="place">
      <span id="place">${WORDS.place}</span>
      <uui-button look="outline" label=${`${WORDS.place}: ${says}`} @click=${() => this.#choose()}
        >${says}</uui-button
      >
    </div>`
  }

  render() {
    const { item } = this.data ?? {}
    if (!item) return nothing
    const plan = this._plan
    const shown = this._elsewhere && this._there ? { ...this._there.plan, back: plan.back } : plan
    const asks = shown && restoreAsk(item.name, shown)
    return html`<uui-dialog-layout headline=${asks?.title ?? restoreAsk(item.name).title}>
      ${plan || this._says ? nothing : html`<uui-loader-bar></uui-loader-bar>`}
      ${
        asks
          ? html`${asks.gone ? html`<p>${asks.gone}</p>` : nothing}
            ${
              asks.back
                ? html`<fieldset aria-label=${WORDS.place}>
                    ${this.#radio(asks.back, false)}${this.#radio(WORDS.another, true)}
                  </fieldset>`
                : nothing
            }
            ${this._elsewhere ? this.#place() : nothing}
            <crombolo-bin-rows .rows=${asks.rows}></crombolo-bin-rows>`
          : nothing
      }
      ${this._says ? html`<p class="wrong" role="alert">${this._says}</p>` : nothing}
      ${actionButtons(
        { kind: 'secondary', label: WORDS.cancel, onClick: () => this._rejectModal() },
        {
          kind: 'primary',
          label: WORDS.restore,
          disabled: this._busy || !this.#going,
          state: this._busy ? 'waiting' : undefined,
          onClick: () => this.#restore(),
        },
      )}
    </uui-dialog-layout>`
  }

  static styles = css`
    uui-dialog-layout {
      width: min(520px, calc(100vw - 4rem));
      box-sizing: border-box;
    }
    p {
      margin: 0 0 12px;
    }
    fieldset {
      min-width: 0;
      margin: 0 0 12px;
      padding: 0;
      border: 0;
    }
    label {
      display: flex;
      align-items: center;
      gap: 12px;
      min-height: 44px;
      overflow-wrap: anywhere;
      cursor: pointer;
    }
    input {
      flex: none;
      width: 20px;
      height: 20px;
      margin: 0;
      accent-color: var(--uui-color-positive);
    }
    .place {
      display: grid;
      gap: 4px;
      margin: 0 0 16px;
    }
    .place span {
      font-weight: 700;
    }
    .wrong {
      margin: 12px 0 0;
      color: var(--uui-color-danger-standalone);
    }
  `
}

customElements.define('crombolo-restore-from-bin-modal', CromboloRestoreFromBinModalElement)
