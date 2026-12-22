/** Words that mean the same, added or changed (story 596). Answers once they are saved. */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbModalBaseElement } from '@umbraco-cms/backoffice/modal'
import { ask } from './ask.js'
import './covered-save-button.js'
import { SETTINGS_FILES } from './covered-save-model.js'
import { actionButtons } from './dialog-actions.js'
import { removeSynonyms, saveSynonyms } from './synonyms-client.js'
import { cultureSays, withWord } from './synonyms-model.js'

export default class CromboloSynonymsModalElement extends UmbModalBaseElement {
  static properties = {
    _words: { state: true },
    _culture: { state: true },
    _typed: { state: true },
    _problem: { state: true },
    _busy: { state: true },
  }

  constructor() {
    super()
    this._words = []
    this._culture = ''
    this._typed = ''
  }

  connectedCallback() {
    super.connectedCallback()
    this._words = [...this.data.group.words]
    this._culture = this.data.group.culture ?? ''
  }

  /** The words with what is typed and not yet added, or undefined where it is refused. */
  #take() {
    const { words, problem } = withWord(
      this._words,
      this._typed,
      this.data.groups,
      this.data.group.id,
    )
    this._problem = problem
    if (problem) return undefined
    this._words = words
    this._typed = ''
    return words
  }

  async #finish(work) {
    this._busy = true
    this._problem = undefined
    try {
      await work()
      this._submitModal()
    } catch (error) {
      this._problem = error.message
    } finally {
      this._busy = false
    }
  }

  #save() {
    const words = this.#take()
    if (!words || words.length < 2) return
    this.#finish(() =>
      saveSynonyms({ id: this.data.group.id, words, culture: this._culture || null }),
    )
  }

  async #remove() {
    const { id, words } = this.data.group
    const sure = await ask(this, {
      headline: 'Remove these synonyms?',
      content: words.join(', '),
      confirmLabel: 'Remove',
    })
    if (sure) this.#finish(() => removeSynonyms(id))
  }

  #languages() {
    const held = this.data.group.culture
    const codes = this.data.languages
    return [null, ...codes, ...(held && !codes.includes(held) ? [held] : [])].map((code) => ({
      name: cultureSays(code),
      value: code ?? '',
      selected: (code ?? '') === this._culture,
    }))
  }

  render() {
    const { id } = this.data.group
    const short = this._words.length + (this._typed.trim() ? 1 : 0) < 2
    return html`<uui-dialog-layout headline=${id ? 'Edit synonyms' : 'Add synonyms'}>
      <div class="words">
        ${this._words.map(
          (word) => html`<span class="word"
            >${word}<uui-button
              compact
              label=${`Take out ${word}`}
              @click=${() => {
                this._words = this._words.filter((other) => other !== word)
              }}
              ><uui-icon name="icon-wrong"></uui-icon></uui-button
          ></span>`,
        )}
      </div>
      <uui-label for="word">Word or phrase</uui-label>
      <div class="typing">
        <uui-input
          id="word"
          label="Word or phrase"
          maxlength="100"
          .value=${this._typed}
          @input=${(event) => {
            this._typed = event.target.value
            this._problem = undefined
          }}
          @keydown=${(event) => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            this.#take()
          }}
        ></uui-input>
        <uui-button look="secondary" label="Add" @click=${() => this.#take()}></uui-button>
      </div>
      ${this._problem ? html`<p role="alert">${this._problem}</p>` : nothing}
      <uui-label for="culture">Language</uui-label>
      <uui-select
        id="culture"
        label="Language"
        .options=${this.#languages()}
        @change=${(event) => {
          this._culture = event.target.value
        }}
      ></uui-select>
      ${actionButtons(
        id && {
          kind: 'danger',
          label: 'Remove',
          disabled: this._busy,
          onClick: () => this.#remove(),
        },
        { kind: 'secondary', label: 'Cancel', onClick: () => this._rejectModal() },
        {
          kind: 'primary',
          label: 'Save',
          covered: { kind: 'settings', item: SETTINGS_FILES.synonyms },
          disabled: this._busy || short,
          onClick: () => this.#save(),
        },
      )}
    </uui-dialog-layout>`
  }

  static styles = css`
    uui-dialog-layout {
      width: min(32rem, calc(100vw - 6rem));
    }
    .words {
      display: flex;
      flex-wrap: wrap;
      gap: var(--uui-size-space-2);
      min-height: var(--uui-size-11);
      align-items: center;
    }
    .word {
      display: inline-flex;
      align-items: center;
      padding-left: var(--uui-size-space-4);
      border-radius: var(--uui-size-5);
      background: var(--uui-color-surface-alt);
      font-weight: 700;
    }
    .typing {
      display: flex;
      gap: var(--uui-size-space-3);
    }
    uui-label {
      display: block;
      margin: var(--uui-size-space-4) 0 var(--uui-size-space-2);
    }
    uui-input,
    uui-select {
      width: 100%;
    }
    [role='alert'] {
      margin: var(--uui-size-space-2) 0 0;
      color: var(--uui-color-danger-standalone);
    }
  `
}

customElements.define('crombolo-synonyms-modal', CromboloSynonymsModalElement)
