/**
 * Received files on the live side's Approvals (story 548): the files sent with the live site's
 * form entries and the media made there, newest first, filtered by where they came from. Each
 * can be downloaded, or added to this site's media in a folder the person picks; a file added
 * before says when, by whom and where, linking to the copy. Nothing is copied otherwise.
 */
import { css, html, nothing, repeat } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { downloadFile } from './download.js'
import { entriesOverview } from './form-entries-client.js'
import './library-folder-picker.js'
import { LiveProblem, liveAddress, readLive, tellProblem } from './live-reads.js'
import { addToLibrary, listReceived, receivedFileUrl } from './received-files-client.js'
import {
  RECEIVED_PAGE,
  receivedFilters,
  receivedQuery,
  receivedRow,
} from './received-files-model.js'

const PREVIEW_WIDTH = 240
const href = (path) => new URL(path, document.baseURI).pathname

export default class CromboloReceivedFilesElement extends UmbLitElement {
  static properties = {
    _filter: { state: true },
    _forms: { state: true },
    _files: { state: true },
    _total: { state: true },
    _failed: { state: true },
    _picking: { state: true },
    _busy: { state: true },
    _notice: { state: true },
  }

  #reading = 0

  constructor() {
    super()
    this._filter = ''
    this._forms = []
  }

  connectedCallback() {
    super.connectedCallback()
    // Only for the filter: someone without form entries is offered the rest.
    entriesOverview('live').then(
      (overview) => {
        this._forms = overview.forms ?? []
      },
      () => {},
    )
    this.#load()
  }

  async #load(more = false) {
    const reading = ++this.#reading
    this._failed = false
    if (!more) this._files = undefined
    try {
      const page = await listReceived({
        ...receivedQuery(this._filter),
        skip: more ? (this._files?.length ?? 0) : 0,
        take: RECEIVED_PAGE,
      })
      if (reading !== this.#reading) return
      this._files = [...(more ? (this._files ?? []) : []), ...(page.items ?? [])]
      this._total = page.total ?? 0
    } catch (problem) {
      if (reading !== this.#reading) return
      this._files = this._files ?? []
      this._failed = true
      tellProblem(this, problem instanceof LiveProblem ? problem : new LiveProblem('failed'))
    }
  }

  async #add(file, folder) {
    this._busy = file.id
    this._notice = undefined
    try {
      await addToLibrary(file.id, folder.key)
      const read = await readLive(`received/${encodeURIComponent(file.id)}`).catch(() => undefined)
      if (read) this._files = this._files.map((each) => (each.id === file.id ? read : each))
      this._picking = undefined
    } catch (error) {
      this._notice = { id: file.id, text: error.message }
    } finally {
      this._busy = undefined
    }
  }

  async #download(file) {
    this._notice = undefined
    try {
      await downloadFile(receivedFileUrl(file.id), file.name)
    } catch {
      this._notice = { id: file.id, text: 'This couldn’t be downloaded' }
    }
  }

  #preview(file) {
    const src = file.mediaKey
      ? liveAddress(`media/${encodeURIComponent(file.mediaKey)}/file`, { width: PREVIEW_WIDTH })
      : receivedFileUrl(file.id)
    return html`<img src=${src} alt="" loading="lazy" />`
  }

  #file(file) {
    const row = receivedRow(file)
    const busy = this._busy === file.id
    return html`<li>
      <div class="preview">
        ${row.picture ? this.#preview(file) : html`<umb-icon name="icon-document"></umb-icon>`}
      </div>
      <div class="about">
        <strong>${row.name}</strong>
        <p class="facts">
          <span>${row.from}</span><span>${row.when}</span>${
            row.size ? html`<span>${row.size}</span>` : nothing
          }${row.type ? html`<span>${row.type}</span>` : nothing}
        </p>
        ${row.added.map((added) => html`<p class="added"><a href=${href(added.link)}>${added.text}</a></p>`)}
        ${
          this._picking === file.id
            ? html`<crombolo-library-folder-picker
                ?busy=${busy}
                @crombolo-folder-picked=${(event) => this.#add(file, event.detail)}
                @crombolo-folder-cancel=${() => {
                  this._picking = undefined
                }}
              ></crombolo-library-folder-picker>`
            : nothing
        }
        ${this._notice?.id === file.id ? html`<p role="alert">${this._notice.text}</p>` : nothing}
      </div>
      <div class="actions">
        <uui-button
          look="secondary"
          label="Add to Media"
          ?disabled=${busy || this._picking === file.id}
          @click=${() => {
            this._picking = file.id
            this._notice = undefined
          }}
        ></uui-button>
        <uui-button look="secondary" label="Download" @click=${() => this.#download(file)}></uui-button>
      </div>
    </li>`
  }

  #list() {
    const files = this._files
    if (!files) return html`<uui-loader-bar></uui-loader-bar>`
    if (this._failed && files.length === 0)
      return html`<p>These couldn’t be read</p>
        <uui-button look="secondary" label="Try again" @click=${() => this.#load()}></uui-button>`
    if (files.length === 0) return html`<p>Nothing received</p>`
    return html`<ul>
        ${repeat(
          files,
          (file) => file.id,
          (file) => this.#file(file),
        )}
      </ul>
      ${
        files.length < (this._total ?? 0)
          ? html`<uui-button look="secondary" label="Load more" @click=${() => this.#load(true)}></uui-button>`
          : nothing
      }`
  }

  render() {
    return html`<uui-box headline="Received files">
      <div class="filters">
        <uui-select
          label="Where from"
          .options=${receivedFilters(this._forms, this._filter)}
          @change=${(event) => {
            this._filter = event.target.value
            this.#load()
          }}
        ></uui-select>
      </div>
      ${this.#list()}
    </uui-box>`
  }

  static styles = css`
    :host {
      display: block;
      padding: var(--uui-size-layout-1, 24px);
    }
    .filters {
      margin-bottom: var(--uui-size-space-5);
    }
    ul {
      list-style: none;
      margin: 0 0 var(--uui-size-space-5);
      padding: 0;
    }
    li {
      display: grid;
      grid-template-columns: 72px 1fr auto;
      gap: var(--uui-size-space-5);
      align-items: start;
      padding: var(--uui-size-space-4) 0;
      border-top: 1px solid var(--uui-color-divider);
    }
    .preview {
      width: 72px;
      height: 72px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--uui-color-surface-alt);
      border-radius: var(--uui-border-radius);
      overflow: hidden;
      font-size: 28px;
    }
    .preview img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    p {
      margin: var(--uui-size-space-2) 0 0;
    }
    .facts {
      display: flex;
      flex-wrap: wrap;
      gap: var(--uui-size-space-4);
      color: var(--uui-color-text-alt);
    }
    a {
      color: var(--uui-color-interactive-emphasis);
    }
    crombolo-library-folder-picker {
      margin-top: var(--uui-size-space-4);
    }
    .actions {
      display: flex;
      gap: var(--uui-size-space-3);
    }
    [role='alert'] {
      color: var(--uui-color-danger-standalone);
    }
  `
}

customElements.define('crombolo-received-files', CromboloReceivedFilesElement)

export { CromboloReceivedFilesElement as element }
