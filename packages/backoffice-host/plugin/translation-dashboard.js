/**
 * The Translations list (story 585): each job, what it holds, its file down and up, and the
 * workspace what came back is reviewed in, opened from its state (story 600).
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { ask } from './ask.js'
import { downloadFile } from './download.js'
import { personWhen } from './person.js'
import {
  cancelJob,
  collectJob,
  fileAddress,
  giveFile,
  previewPage,
  readJob,
  readJobs,
} from './translation-client.js'
import {
  jobActions,
  jobHolds,
  jobPreviews,
  jobState,
  opensWorkspace,
  serviceSays,
  sharedWithWords,
  skippedLines,
} from './translation-model.js'
import { openNewJob, takeNotSent } from './translation-nav.js'
import { tellWorkspacesChanged } from './workspace-client.js'
import { showWorkspace } from './workspaces-state.js'

export default class CromboloTranslationsElement extends UmbLitElement {
  static properties = {
    _found: { state: true },
    _job: { state: true },
    _busy: { state: true },
    _message: { state: true },
    _notSent: { state: true },
  }

  #section = /\/section\/([^/]+)/.exec(location.pathname)?.[1] ?? 'content'

  constructor() {
    super()
    this._found = undefined
    this._job = undefined
    this._busy = false
    this._message = ''
    this._notSent = []
  }

  connectedCallback() {
    super.connectedCallback()
    this._notSent = takeNotSent()
    const opened = new URLSearchParams(location.search).get('job')
    this.#run(async () => {
      await this.#load()
      if (opened) this._job = await readJob(opened)
    })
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

  async #tryNow(job) {
    await this.#run(async () => {
      this._job = await collectJob(job.id)
      await this.#load()
    })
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

  async #preview(asked) {
    // Opened by the click itself, or the browser blocks it.
    const shown = window.open('', '_blank')
    await this.#run(async () => {
      try {
        const { url } = await previewPage(asked)
        if (shown) shown.location.replace(url)
      } catch (error) {
        shown?.close()
        throw error
      }
    })
  }

  #detail(job) {
    const may = jobActions(job)
    const waits = serviceSays(job, (iso) =>
      this.localize.date(iso, { dateStyle: 'medium', timeStyle: 'short' }),
    )
    const shared = sharedWithWords(job.sharedWith)
    return html`<div class="detail">
      ${waits ? html`<p>${waits}</p>` : nothing}
      ${shared ? html`<p>Shared with ${shared}</p>` : nothing}
      <ul>
        ${job.items.map(
          (item) => html`<li>
            ${item.name}
            ${item.sourceChanged ? html`<uui-tag look="secondary">Changed since</uui-tag>` : nothing}
            ${jobPreviews(job, item).map(
              (one) => html`<button
                type="button"
                class="link"
                aria-label="${one.label}: ${item.name}"
                ?disabled=${this._busy}
                @click=${() => this.#preview(one)}>
                ${one.label}
              </button>`,
            )}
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
          may.tryNow
            ? html`<uui-button
                look="secondary"
                label="Try now"
                ?disabled=${this._busy}
                @click=${() => this.#tryNow(job)}></uui-button>`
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
      <div class="head">
        <button type="button" aria-expanded=${open} @click=${() => this.#open(job.id)}>
          <strong>${job.name}</strong>
          <span>${jobHolds(job)}</span>
          <span>${personWhen({ ...job.sentBy, when: this.localize.date(job.sentAt) })}</span>
        </button>
        ${
          opensWorkspace(job)
            ? html`<button type="button" class="state link" @click=${() => showWorkspace(job.workspace.key)}>
                ${jobState(job)}
              </button>`
            : html`<span class="state">${jobState(job)}</span>`
        }
      </div>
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
              label="New translation job"
              @click=${() => openNewJob({}, this.#section)}></uui-button>`
          : nothing
      }
      ${this._message ? html`<p class="problem" role="alert">${this._message}</p>` : nothing}
      ${
        this._notSent.length > 0
          ? html`<uui-box headline="Not sent">
              <ul>
                ${skippedLines(this._notSent).map((line) => html`<li>${line}</li>`)}
              </ul>
            </uui-box>`
          : nothing
      }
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
    .head {
      display: grid;
      grid-template-columns: 1fr minmax(8rem, auto);
      align-items: center;
      gap: var(--uui-size-space-4, 12px);
    }
    .head > button:first-child {
      display: grid;
      grid-template-columns: 2fr 1fr 1.5fr;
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
    .link {
      padding: 0;
      border: 0;
      background: none;
      font: inherit;
      text-align: left;
      color: var(--uui-color-interactive);
      text-decoration: underline;
      cursor: pointer;
    }
    uui-box[headline='Not sent'] {
      margin-bottom: var(--uui-size-space-5, 18px);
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
      color: var(--uui-color-danger-standalone);
    }
  `
}

customElements.define('crombolo-translations', CromboloTranslationsElement)
