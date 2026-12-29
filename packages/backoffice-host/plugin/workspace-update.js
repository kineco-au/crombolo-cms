/**
 * "Update from Main" for one item a workspace changed (story 679). What only Main changed
 * comes in at once; where both changed a field or block of lines, the update view takes the
 * item's place and asks each: *Keep mine*, *Keep Main's*, and for a file's block *Edit*. The
 * cards that show Main's and mine, side by side or combined, are the Changes view's too.
 * docs/workspaces.md.
 */
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import {
  changedPieces,
  chooseSideBySide,
  sideBySide,
  tellWorkspacesChanged,
  updateAnswers,
  workspacesApi,
} from './workspace-client.js'

export { CHANGED_IN_MAIN, UPDATE_LABEL } from './workspace-client.js'

/**
 * Starts *Update from Main* for `item` (`{ page }` or `{ path }`): with nothing both changed
 * it is done there and then; otherwise answers what the update view asks, `{ diff }`.
 */
export async function beginUpdate(workspaceKey, item) {
  const diff = await workspacesApi.changeDiff(workspaceKey, item)
  if ((diff.clashes ?? []).length > 0) return { diff }
  await workspacesApi.update(workspaceKey, item)
  tellWorkspacesChanged()
  return { done: true }
}

const MINE = {
  label: 'Mine',
  colour: '#8f3a20',
  border: '#ecd3c4',
  ground: '#fdf5f0',
  mark: '#f6c9b4',
}
const MAINS = {
  label: "Main's",
  colour: '#1d3f63',
  border: '#c9d8e8',
  ground: '#f2f6fa',
  mark: '#bcd3ea',
}

/** A text with what differs from `other` highlighted. */
const highlighted = (text, other, side) =>
  changedPieces(text, other).map((piece) =>
    piece.changed
      ? html`<mark style=${`background:${side.mark}`}>${piece.text}</mark>`
      : html`<span>${piece.text}</span>`,
  )

/** The *Side by side* / *Combined* toggle, remembered between visits. */
export const viewToggle = (side, choose) =>
  html`<div class="toggle" role="group" aria-label="View">
    <button type="button" aria-pressed=${side ? 'true' : 'false'} @click=${() => choose(true)}>Side by side</button>
    <button type="button" aria-pressed=${side ? 'false' : 'true'} @click=${() => choose(false)}>Combined</button>
  </div>`

/** One side's text in a card, headed by whose it is. */
const sideBox = (side, text, other, code) =>
  html`<div class="side">
    <span class="whose" style=${`color:${side.colour}`}>${side.label}</span>
    <div class=${code ? 'text code' : 'text'} style=${`border-color:${side.border};background:${side.ground}`}>${highlighted(text, other, side)}</div>
  </div>`

/** Main's above mine, in one box. */
const combinedBox = (card, code) =>
  html`<div class="combined">
    <div class="row" style=${`background:${MAINS.ground}`}>
      <span class="whose" style=${`color:${MAINS.colour}`}>${MAINS.label}</span>
      <div class=${code ? 'text code' : 'text'}>${highlighted(card.theirs, card.mine, MAINS)}</div>
    </div>
    <div class="row" style=${`background:${MINE.ground}`}>
      <span class="whose" style=${`color:${MINE.colour}`}>${MINE.label}</span>
      <div class=${code ? 'text code' : 'text'}>${highlighted(card.mine, card.theirs, MINE)}</div>
    </div>
  </div>`

export const cardStyles = css`
  :host {
    display: block;
    color: var(--uui-color-text, #2b1a13);
    font-size: 15px;
    line-height: 1.4;
  }
  .toggle {
    display: inline-flex;
    border: 1px solid var(--uui-color-border, #d9c8bb);
    border-radius: 999px;
    overflow: hidden;
  }
  .toggle button {
    min-height: 40px;
    padding: 0 16px;
    border: 0;
    font: inherit;
    cursor: pointer;
    background: var(--uui-color-surface, #fff);
    color: var(--uui-color-text, #4a2c1f);
  }
  .toggle button[aria-pressed='true'] {
    background: var(--uui-color-text, #4a2c1f);
    color: var(--uui-color-surface, #fff);
  }
  .card {
    border: 1px solid var(--uui-color-border, #e5d5c8);
    border-radius: 14px;
    background: var(--uui-color-surface, #fff);
    margin: 0;
    padding: 16px 20px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }
  .card h2,
  .card legend {
    margin: 0;
    padding: 0 0 6px;
    font-size: 16px;
    font-weight: 700;
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }
  .side {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }
  .whose {
    font-size: 13px;
    font-weight: 700;
  }
  .text {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    min-height: 22px;
  }
  .side .text {
    border: 1px solid;
    border-radius: 8px;
    padding: 10px 12px;
  }
  .code {
    font: 14px/1.6 ui-monospace, Menlo, monospace;
  }
  mark {
    color: inherit;
  }
  .combined {
    border: 1px solid var(--uui-color-border, #e5d5c8);
    border-radius: 8px;
    overflow: hidden;
  }
  .combined .row {
    display: flex;
    gap: 12px;
    padding: 10px 12px;
  }
  .combined .row + .row {
    border-top: 1px solid var(--uui-color-border, #e5d5c8);
  }
  .combined .whose {
    flex: 0 0 56px;
  }
  .combined .text {
    flex: 1;
    min-width: 0;
  }
`

/** What one change differs from Main's by: a card per field or block of lines. */
export class CromboloChangeCards extends LitElement {
  static properties = {
    cards: { attribute: false },
    side: { type: Boolean },
    code: { type: Boolean },
  }

  constructor() {
    super()
    this.cards = []
    this.side = true
    this.code = false
  }

  render() {
    return html`${(this.cards ?? []).map(
      (card) => html`<section class="card">
        <h2>${card.field}</h2>
        ${
          this.side
            ? html`<div class="pair">${sideBox(MAINS, card.theirs, card.mine, this.code)}${sideBox(MINE, card.mine, card.theirs, this.code)}</div>`
            : combinedBox(card, this.code)
        }
      </section>`,
    )}`
  }

  static styles = [
    cardStyles,
    css`
      :host {
        display: flex;
        flex-direction: column;
        gap: 16px;
      }
    `,
  ]
}

customElements.define('crombolo-change-cards', CromboloChangeCards)

/**
 * The update view: "Update <item> from Main", a card per clash with *Keep mine* or *Keep
 * Main's* (and *Edit* for a file's block, as text starting from mine), then *Update* or
 * *Cancel*. Tells `crombolo-updated` once updated and `crombolo-cancel` when left.
 */
export class CromboloUpdateView extends LitElement {
  static properties = {
    workspaceKey: { attribute: false },
    item: { attribute: false },
    name: { attribute: false },
    diff: { attribute: false },
    _side: { state: true },
    _chosen: { state: true },
    _said: { state: true },
    _busy: { state: true },
  }

  #edited = {}

  constructor() {
    super()
    this._side = sideBySide()
    this._chosen = {}
    this._said = ''
    this._busy = false
  }

  #choose(id, choice) {
    this._chosen = { ...this._chosen, [id]: choice }
  }

  #leave() {
    this.dispatchEvent(new CustomEvent('crombolo-cancel', { bubbles: true, composed: true }))
  }

  async #update() {
    this._said = ''
    this._busy = true
    try {
      const answers = updateAnswers(this.diff?.clashes, this._chosen, this.#edited)
      const against = Object.fromEntries(
        (this.diff?.clashes ?? []).map((clash) => [clash.id, clash.against]),
      )
      await workspacesApi.update(this.workspaceKey, { ...this.item, answers, against })
      tellWorkspacesChanged()
      this.dispatchEvent(new CustomEvent('crombolo-updated', { bubbles: true, composed: true }))
    } catch (error) {
      this._said = error.message
      await this.#lookAgain()
    } finally {
      this._busy = false
    }
  }

  /** What both changed as it is now, each still as it was shown keeping what was chosen for it. */
  async #lookAgain() {
    const before = new Map((this.diff?.clashes ?? []).map((clash) => [clash.id, clash.against]))
    const diff = await workspacesApi.changeDiff(this.workspaceKey, this.item).catch(() => null)
    if (!diff) return
    const same = new Set(
      (diff.clashes ?? []).filter((c) => before.get(c.id) === c.against).map((c) => c.id),
    )
    const kept = (chosen) =>
      Object.fromEntries(Object.entries(chosen).filter(([id]) => same.has(id)))
    this.#edited = kept(this.#edited)
    this._chosen = kept(this._chosen)
    this.diff = diff
  }

  #choices(clash, group) {
    const chosen = this._chosen[clash.id] ?? 'mine'
    const radio = (value, label) =>
      html`<label class="choice">
        <input type="radio" name=${group} .checked=${chosen === value} @change=${() => this.#choose(clash.id, value)} />${label}
      </label>`
    return { chosen, radio }
  }

  #clash(clash, at) {
    const code = this.diff?.code === true
    const group = `clash-${at}`
    const { chosen, radio } = this.#choices(clash, group)
    const edit = code ? radio('edit', 'Edit') : nothing
    const editor =
      chosen === 'edit'
        ? html`<textarea
            class="code"
            aria-label=${`${clash.field}, as you want it`}
            spellcheck="false"
            rows=${Math.max(3, String(this.#edited[clash.id] ?? clash.mine).split('\n').length + 1)}
            .value=${this.#edited[clash.id] ?? clash.mine}
            @input=${(event) => {
              this.#edited[clash.id] = event.target.value
            }}
          ></textarea>`
        : nothing
    return html`<fieldset class="card">
      <legend>${clash.field}</legend>
      ${
        this._side
          ? html`<div class="pair">
              <div class="side">${sideBox(MINE, clash.mine, clash.theirs, code)}${radio('mine', 'Keep mine')}</div>
              <div class="side">${sideBox(MAINS, clash.theirs, clash.mine, code)}${radio('theirs', "Keep Main's")}</div>
            </div>
            ${code ? html`<div class="choices">${edit}</div>` : nothing}`
          : html`${combinedBox(clash, code)}
            <div class="choices">${radio('mine', 'Keep mine')}${radio('theirs', "Keep Main's")}${edit}</div>`
      }
      ${editor}
    </fieldset>`
  }

  render() {
    return html`<form @submit=${(event) => event.preventDefault()} aria-labelledby="update-heading">
      <a href="#back" class="back" @click=${(event) => {
        event.preventDefault()
        this.#leave()
      }}>‹ Back</a>
      <div class="head">
        <h1 id="update-heading">Update ${this.name} from Main</h1>
        ${viewToggle(this._side, (side) => {
          this._side = side
          chooseSideBySide(side)
        })}
      </div>
      ${(this.diff?.clashes ?? []).map((clash, at) => this.#clash(clash, at))}
      ${this._said ? html`<p class="said" role="alert">${this._said}</p>` : nothing}
      <div class="actions">
        <uui-button look="secondary" label="Cancel" @click=${() => this.#leave()}>Cancel</uui-button>
        <uui-button look="primary" color="positive" label="Update" ?disabled=${this._busy} @click=${() => this.#update()}>Update</uui-button>
      </div>
    </form>`
  }

  static styles = [
    cardStyles,
    css`
      form {
        width: 100%;
        max-width: 1000px;
        margin: 0 auto;
        box-sizing: border-box;
        padding: 24px 32px 32px;
        display: flex;
        flex-direction: column;
        gap: 16px;
      }
      .back {
        align-self: flex-start;
        display: inline-flex;
        align-items: center;
        min-height: 44px;
        color: var(--uui-color-interactive, #8f3a20);
      }
      .head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }
      h1 {
        margin: 0;
        font-size: 28px;
      }
      .card {
        padding: 16px 20px 8px;
      }
      .choice {
        display: flex;
        align-items: center;
        gap: 10px;
        min-height: 44px;
        cursor: pointer;
      }
      .choice input {
        width: 20px;
        height: 20px;
        margin: 0;
      }
      .choices {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 24px;
      }
      textarea {
        width: 100%;
        box-sizing: border-box;
        padding: 10px 12px;
        border: 1px solid var(--uui-color-border-standalone, #b9a394);
        border-radius: 8px;
        resize: vertical;
        margin-bottom: 8px;
      }
      .said {
        margin: 0;
        color: var(--uui-color-danger, #a03d22);
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
      }
    `,
  ]
}

customElements.define('crombolo-update-view', CromboloUpdateView)
