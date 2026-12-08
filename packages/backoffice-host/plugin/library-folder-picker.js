/**
 * Where a copy of a received file goes (story 548): this side's media folders, as the tab's
 * workspace holds them, opened a level at a time, in the page rather than a dialog. Says
 * `crombolo-folder-picked` with `{ key, name }` (key null for the top), or
 * `crombolo-folder-cancel`.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { mediaFolders } from './received-files-client.js'

export class CromboloLibraryFolderPickerElement extends UmbLitElement {
  static properties = {
    busy: { type: Boolean },
    _trail: { state: true },
    _folders: { state: true },
    _failed: { state: true },
  }

  #reading = 0

  connectedCallback() {
    super.connectedCallback()
    this._trail = []
    this.#read()
  }

  async #read() {
    const reading = ++this.#reading
    this._folders = undefined
    this._failed = false
    try {
      const folders = await mediaFolders(this._trail.at(-1)?.key ?? null)
      if (reading === this.#reading) this._folders = folders
    } catch {
      if (reading === this.#reading) this._failed = true
    }
  }

  #open(trail) {
    this._trail = trail
    this.#read()
  }

  #say(name, detail) {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }))
  }

  #crumbs() {
    const trail = this._trail
    return html`<nav class="crumbs" aria-label="Folder">
      ${[{ key: null, name: 'Media' }, ...trail].map((folder, index) =>
        index === trail.length
          ? html`<span aria-current="location">${folder.name}</span>`
          : html`<button type="button" @click=${() => this.#open(trail.slice(0, index))}>
                ${folder.name}</button
              ><span aria-hidden="true">/</span>`,
      )}
    </nav>`
  }

  #list() {
    if (this._failed)
      return html`<p>The folders couldn’t be read</p>
        <uui-button look="secondary" label="Try again" @click=${() => this.#read()}></uui-button>`
    if (!this._folders) return html`<uui-loader-bar></uui-loader-bar>`
    if (this._folders.length === 0) return nothing
    return html`<ul>
      ${this._folders.map(
        (folder) => html`<li>
          <button type="button" @click=${() => this.#open([...this._trail, folder])}>
            <umb-icon name="icon-folder"></umb-icon>${folder.name}
          </button>
        </li>`,
      )}
    </ul>`
  }

  render() {
    const here = this._trail.at(-1) ?? { key: null, name: 'Media' }
    return html`${this.#crumbs()} ${this.#list()}
      <div class="actions">
        <uui-button
          look="primary"
          label="Add here"
          ?disabled=${this.busy}
          @click=${() => this.#say('crombolo-folder-picked', { key: here.key, name: here.name })}
        ></uui-button>
        <uui-button
          look="secondary"
          label="Cancel"
          ?disabled=${this.busy}
          @click=${() => this.#say('crombolo-folder-cancel')}
        ></uui-button>
      </div>`
  }

  static styles = css`
    :host {
      display: block;
      padding: var(--uui-size-space-4);
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius);
    }
    .crumbs {
      display: flex;
      flex-wrap: wrap;
      gap: var(--uui-size-space-2);
      font-weight: 700;
    }
    button {
      font: inherit;
      color: var(--uui-color-interactive);
      background: none;
      border: none;
      padding: 0;
      cursor: pointer;
    }
    button:hover {
      color: var(--uui-color-interactive-emphasis);
      text-decoration: underline;
    }
    ul {
      list-style: none;
      margin: var(--uui-size-space-3) 0 0;
      padding: 0;
      max-height: 240px;
      overflow: auto;
    }
    li button {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-3);
      padding: var(--uui-size-space-2) 0;
      font-weight: 400;
    }
    .actions {
      display: flex;
      gap: var(--uui-size-space-4);
      margin-top: var(--uui-size-space-4);
    }
  `
}

customElements.define('crombolo-library-folder-picker', CromboloLibraryFolderPickerElement)
