/**
 * The Translations screen (story 585): each job, what it holds, its file down and up, and the
 * workspace what came back is reviewed in.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { umbOpenModal } from '@umbraco-cms/backoffice/modal'
import { ask } from './ask.js'
import { downloadFile } from './download.js'
import { SEND_MODAL } from './translation.js'
import { cancelJob, fileAddress, giveFile, readJob, readJobs } from './translation-client.js'
import { jobActions, jobHolds, jobState } from './translation-model.js'
import { tellWorkspacesChanged } from './workspace-client.js'
import { showWorkspace } from './workspaces-state.js'

export default class CromboloTranslationsElement extends UmbLitElement {
  static properties = {
    _found: { state: true },
    _job: { state: true },
    _busy: { state: true },
    _message: { state: true },
  }

  constructor() {
    super()
    this._found = undefined
    this._job = undefined
    this._busy = false
    this._message = ''
  }

  connectedCallback() {
    super.connectedCallback()
    this.#run(() => this.#load())
  }

  async #run(work) {
    this._busy = true
    this._message = ''
    try {
      await work()
    } catch (error) {
      this._message = error.message
    } finally {
      this._busy = false
    }
  }

  async #load() {
    this._found = await readJobs()
  }

  async #open(id) {
    if (this._job?.id === id) {
      this._job = undefined
      return
    }
    await this.#run(async () => {
      this._job = await readJob(id)
    })
  }

  async #send() {
    const sent = await umbOpenModal(this, SEND_MODAL, {
      modal: { type: 'sidebar', size: 'small' },
      data: {},
    }).catch(() => undefined)
    if (sent) await this.#run(() => this.#load())
  }

  async #upload(id, input) {
    const [file] = input.files ?? []
    if (!file) return
    await this.#run(async () => {
      this._job = await giveFile(id, await file.text())
      tellWorkspacesChanged()
      await this.#load()
    })
    input.value = ''
  }

  async #cancel(job) {
    const sure = await ask(this, {
      headline: 'Cancel this translation?',
      content: job.name,
      confirmLabel: 'Cancel translation',
    })
    if (!sure) return
    await this.#run(async () => {
      this._job = await cancelJob(job.id)
      await this.#load()
    })
  }

  #detail(job) {
    const may = jobActions(job)
    return html`<div class="detail">
      <ul>
        ${job.items.map(
          (item) => html`<li>
            ${item.name}
            ${item.sourceChanged ? html`<uui-tag look="secondary">Changed since</uui-tag>` : nothing}
            ${
              item.problems.length
                ? html`<ul>
                    ${item.problems.map((p) => html`<li>${p.label}: ${p.says}</li>`)}
                  </ul>`
                : nothing
            }
          </li>`,
        )}
      </ul>
      <div class="actions">
        ${
          may.review
            ? html`<uui-button
                look="primary"
                label="Review"
                @click=${() => showWorkspace(job.workspace.key)}></uui-button>`
            : nothing
        }
        ${
          may.download
            ? html`<uui-button
                look="secondary"
                label="Download file"
                ?disabled=${this._busy}
                @click=${() =>
                  this.#run(() =>
                    downloadFile(fileAddress(job.id), 'translation.xlf'),
                  )}></uui-button>`
            : nothing
        }
        ${
          may.upload
            ? html`<uui-button
                  look="secondary"
                  label="Upload translation"
                  ?disabled=${this._busy}
                  @click=${() => this.renderRoot.querySelector('input[type=file]').click()}></uui-button>
                <input
                  type="file"
                  accept=".xlf,.xliff"
                  aria-label="Translated file"
                  hidden
                  @change=${(event) => this.#upload(job.id, event.target)} />`
            : nothing
        }
        ${
          may.cancel
            ? html`<uui-button
                look="secondary"
                color="danger"
                label="Cancel translation"
                ?disabled=${this._busy}
                @click=${() => this.#cancel(job)}></uui-button>`
            : nothing
        }
      </div>
    </div>`
  }

  #row(job) {
    const open = this._job?.id === job.id
    return html`<li class="job">
      <button type="button" aria-expanded=${open} @click=${() => this.#open(job.id)}>
        <strong>${job.name}</strong>
        <span>${jobHolds(job)}</span>
        <span>${job.sentBy.name}, ${this.localize.date(job.sentAt)}</span>
        <span>${jobState(job)}</span>
      </button>
      ${open ? this.#detail(this._job) : nothing}
    </li>`
  }

  render() {
    const found = this._found
    return html`<uui-box headline="Translations">
      ${
        found?.maySend
          ? html`<uui-button
              slot="header-actions"
              look="primary"
              label="Send for translation"
              @click=${() => this.#send()}></uui-button>`
          : nothing
      }
      ${this._message ? html`<p class="problem" role="alert">${this._message}</p>` : nothing}
      ${
        !found
          ? this._message
            ? nothing
            : html`<uui-loader></uui-loader>`
          : found.items.length === 0
            ? html`<p>Nothing has been sent.</p>`
            : html`<ul class="jobs">
                ${found.items.map((job) => this.#row(job))}
              </ul>`
      }
    </uui-box>`
  }

  static styles = css`
    :host {
      display: block;
      padding: var(--uui-size-layout-1);
    }
    .jobs {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .job {
      border-bottom: 1px solid var(--uui-color-divider);
    }
    .job > button {
      display: grid;
      grid-template-columns: 2fr 1fr 1.5fr 1fr;
      gap: var(--uui-size-space-4, 12px);
      width: 100%;
      padding: var(--uui-size-space-4, 12px) 0;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .job span {
      color: var(--uui-color-text-alt);
    }
    .detail {
      padding: 0 0 var(--uui-size-space-5, 18px);
    }
    .detail ul {
      margin: 0 0 var(--uui-size-space-4, 12px);
      padding-left: var(--uui-size-space-5, 18px);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--uui-size-space-3, 9px);
    }
    .problem {
      color: var(--uui-color-danger);
    }
  `
}

customElements.define('crombolo-translations', CromboloTranslationsElement)
