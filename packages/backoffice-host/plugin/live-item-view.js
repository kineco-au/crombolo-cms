/**
 * A page or media item on the live side (story 546), as published there: its name and type,
 * how it differs from this side, when and in which change it went live, its values as text
 * by culture, a media item's file, and its history there. Open on this side by its key. It
 * offers nothing that saves, publishes, moves, deletes or uploads there; a media item made on
 * the live site may be added to this site's media (story 548), which writes this site only.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { downloadFile } from './download.js'
import {
  cultureTabs,
  fileSize,
  herePath,
  historyRows,
  isPicture,
  liveIn,
  liveSince,
  markLine,
  PREVIEW_WIDTH,
  valuesFor,
  variantFor,
} from './live-items.js'
import { LiveProblem, liveAddress, readLive, tellProblem } from './live-reads.js'
import './library-folder-picker.js'
import { addToLibrary } from './received-files-client.js'
import { addedLine } from './received-files-model.js'

const href = (path) => new URL(path, document.baseURI).pathname

/** Sent up with the item read, so the tree can open the levels down to it. */
export const LIVE_ITEM_EVENT = 'crombolo-live-item'

export class CromboloLiveItemViewElement extends UmbLitElement {
  static properties = {
    kind: { type: String },
    key: { type: String },
    _item: { state: true },
    _problem: { state: true },
    _culture: { state: true },
    _downloadFailed: { state: true },
    _picking: { state: true },
    _adding: { state: true },
    _added: { state: true },
    _addFailed: { state: true },
  }

  #reading = 0

  constructor() {
    super()
    this.kind = 'content'
  }

  willUpdate(changed) {
    if (changed.has('key') || changed.has('kind')) this.#read()
  }

  async #read() {
    const reading = ++this.#reading
    this._item = undefined
    this._problem = undefined
    this._downloadFailed = false
    this._picking = false
    this._added = undefined
    this._addFailed = undefined
    if (!this.key) return
    try {
      const item = await readLive(`${this.kind}/${encodeURIComponent(this.key)}`)
      if (reading !== this.#reading) return
      this._item = item
      this._culture = cultureTabs(item)[0]
      this.dispatchEvent(
        new CustomEvent(LIVE_ITEM_EVENT, { detail: item, bubbles: true, composed: true }),
      )
      if (this.kind === 'media' && item.madeThere) this.#readAdded(item, reading)
    } catch (problem) {
      if (reading !== this.#reading) return
      this._problem = problem instanceof LiveProblem ? problem : new LiveProblem('failed')
      tellProblem(this, this._problem)
    }
  }

  async #download() {
    const item = this._item
    this._downloadFailed = false
    try {
      await downloadFile(
        liveAddress(`media/${encodeURIComponent(item.key)}/file`),
        item.file?.name ?? item.name,
      )
    } catch {
      this._downloadFailed = true
    }
  }

  /** The copies already made here, as received files say them; none shown where it can't be read. */
  async #readAdded(item, reading = this.#reading) {
    const read = await readLive(`received/m-${encodeURIComponent(item.key)}`).catch(() => undefined)
    if (reading === this.#reading)
      this._added = (read?.added ?? []).map((added) => addedLine(added))
  }

  async #add(item, folder) {
    this._adding = true
    this._addFailed = undefined
    try {
      await addToLibrary(`m-${item.key}`, folder.key)
      this._picking = false
      await this.#readAdded(item)
    } catch (error) {
      this._addFailed = error.message
    } finally {
      this._adding = false
    }
  }

  #library(item) {
    const added = (this._added ?? []).map(
      (line) => html`<p class="added"><a href=${href(line.link)}>${line.text}</a></p>`,
    )
    if (!this._picking) return added
    return html`${added}<crombolo-library-folder-picker
      ?busy=${this._adding}
      @crombolo-folder-picked=${(event) => this.#add(item, event.detail)}
      @crombolo-folder-cancel=${() => {
        this._picking = false
      }}
    ></crombolo-library-folder-picker>`
  }

  #problem() {
    const problem = this._problem
    if (problem.kind === 'missing') return html`<p>Not on the live site</p>`
    if (problem.kind === 'forbidden') return html`<p>${problem.title}</p>`
    if (problem.kind === 'needs-newer-release') return nothing
    return html`<p>This couldn't be read</p>
      <uui-button look="secondary" label="Try again" @click=${() => this.#read()}></uui-button>`
  }

  #mark(item) {
    const line = markLine(item.here)
    if (!line) return nothing
    return html`<p class="mark" data-mark="live-here">
      ${line.link ? html`<a href=${href(line.link)}>${line.text}</a>` : line.text}
    </p>`
  }

  #file(item) {
    const file = item.file
    if (!file) return nothing
    const at = (width) =>
      liveAddress(`media/${encodeURIComponent(item.key)}/file`, width ? { width } : {})
    return html`<div class="file">
      ${
        isPicture(file)
          ? html`<img src=${at(PREVIEW_WIDTH)} alt=${item.name} loading="lazy" />`
          : nothing
      }
      <p class="file-name">${file.name}${file.bytes ? html` · ${fileSize(file.bytes)}` : nothing}</p>
    </div>`
  }

  #values(item, culture) {
    if (!liveIn(item, culture))
      return html`<uui-box><p class="not-live">Not published there</p></uui-box>`
    const values = valuesFor(item, culture)
    if (values.length === 0) return nothing
    return html`<uui-box>
      <dl>
        ${values.map(
          (value) => html`<dt>${value.label}</dt>
            <dd>${value.text}</dd>`,
        )}
      </dl>
    </uui-box>`
  }

  #history(item) {
    const rows = historyRows(item.history)
    if (rows.length === 0) return nothing
    return html`<uui-box headline="History">
      <ol class="history">
        ${rows.map(
          (row) => html`<li>
            <span class="at">${row.at}</span>
            ${row.by ? html`<span>${row.by}</span>` : nothing}
            ${row.change ? html`<span>${row.change}</span>` : nothing}
            ${row.live ? html`<uui-tag look="secondary">Live</uui-tag>` : nothing}
          </li>`,
        )}
      </ol>
    </uui-box>`
  }

  render() {
    if (!this.key) return nothing
    if (this._problem) return html`<uui-box class="problem">${this.#problem()}</uui-box>`
    const item = this._item
    if (!item) return html`<uui-loader-bar></uui-loader-bar>`
    const media = this.kind === 'media'
    const tabs = cultureTabs(item)
    const culture = this._culture
    const since = liveIn(item, culture) ? liveSince(item, culture) : undefined
    const name = variantFor(item, culture)?.name ?? item.name
    return html`<uui-box>
        <div class="head">
          <umb-icon name=${item.type?.icon ?? (media ? 'icon-picture' : 'icon-document')}></umb-icon>
          <div>
            <h2>${name}</h2>
            ${item.type?.name ? html`<p class="type">${item.type.name}</p>` : nothing}
          </div>
        </div>
        ${this.#mark(item)}
        ${media && item.madeThere ? html`<p class="mark">Made on the live site</p>` : nothing}
        ${since ? html`<p class="since">${since}</p>` : nothing}
        ${media ? this.#file(item) : nothing}
        <div class="actions">
          ${
            media && item.file && item.madeThere
              ? html`<uui-button
                  look="secondary"
                  label="Add to Media"
                  ?disabled=${this._picking}
                  @click=${() => {
                    this._picking = true
                  }}
                ></uui-button>`
              : nothing
          }
          ${
            media && item.file
              ? html`<uui-button
                    look="secondary"
                    label="Download"
                    @click=${() => this.#download()}
                  ></uui-button>
                  <a
                    href=${item.file.url ?? liveAddress(`media/${encodeURIComponent(item.key)}/file`)}
                    target="_blank"
                    rel="noopener"
                    >Open on the live site</a
                  >`
              : nothing
          }
          <a href=${href(herePath(this.kind, item.key))}>Open on this side</a>
        </div>
        ${this._downloadFailed ? html`<p role="alert">This couldn't be downloaded</p>` : nothing}
        ${media ? this.#library(item) : nothing}
        ${this._addFailed ? html`<p role="alert">${this._addFailed}</p>` : nothing}
      </uui-box>
      ${
        tabs.length > 0
          ? html`<uui-tab-group>
              ${tabs.map(
                (tab) =>
                  html`<uui-tab
                    label=${tab}
                    ?active=${tab === culture}
                    @click=${() => {
                      this._culture = tab
                    }}
                    >${tab}</uui-tab
                  >`,
              )}
            </uui-tab-group>`
          : nothing
      }
      ${this.#values(item, culture)}
      ${this.#history(item)}`
  }

  static styles = css`
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-layout-1);
      padding: var(--uui-size-layout-1);
    }
    .head {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-4);
    }
    .head umb-icon {
      font-size: 24px;
    }
    h2 {
      margin: 0;
      font-size: var(--uui-type-h4-size);
    }
    p {
      margin: var(--uui-size-space-3) 0 0;
    }
    .type,
    .since,
    .file-name {
      color: var(--uui-color-text-alt);
    }
    .mark {
      font-weight: 700;
    }
    a {
      color: var(--uui-color-interactive-emphasis);
    }
    .actions {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-5);
      margin-top: var(--uui-size-space-5);
    }
    .file img {
      display: block;
      max-width: 100%;
      max-height: 480px;
      margin-top: var(--uui-size-space-5);
      border-radius: var(--uui-border-radius);
    }
    dl {
      margin: 0;
      display: grid;
      grid-template-columns: minmax(120px, 30%) 1fr;
      gap: var(--uui-size-space-4) var(--uui-size-space-5);
    }
    dt {
      font-weight: 700;
    }
    dd {
      margin: 0;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .not-live {
      margin: 0;
      color: var(--uui-color-text-alt);
    }
    .history {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .history li {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-4);
      padding: var(--uui-size-space-3) 0;
      border-bottom: 1px solid var(--uui-color-divider);
    }
    .history li:last-child {
      border-bottom: none;
    }
    .at {
      min-width: 7em;
      color: var(--uui-color-text-alt);
    }
    crombolo-library-folder-picker {
      margin-top: var(--uui-size-space-5);
    }
    .problem uui-button {
      margin-top: var(--uui-size-space-4);
    }
  `
}

customElements.define('crombolo-live-item-view', CromboloLiveItemViewElement)
