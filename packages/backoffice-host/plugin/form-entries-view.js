/**
 * Form entries in Approvals (story 542): those waiting for review (`?review=1`), one form's
 * (`?form=<key>`), or those sent to this site while another holds the rest (`&here=true`).
 * What a person does here: read what was sent, open the files sent with it, approve or reject
 * it, delete it, and take a form's entries away as CSV.
 *
 * A sensitive field arrives already redacted, withheld by the server rather than hidden here,
 * so this says it is withheld rather than pretending the answer was blank.
 */

import { css, html, nothing, repeat } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { ask } from './ask.js'
import {
  deleteEntry,
  downloadEntriesCsv,
  entriesOverview,
  entriesToReview,
  entryFileUrl,
  formEntries,
  setEntryState,
} from './form-entries-client.js'
import { entryShown } from './form-entries-words.js'
import { entriesLibraryOptions } from './form-picker-options.js'
import { listLibraryForms } from './forms-client.js'

const STATES = [
  ['', 'Any state'],
  ['submitted', 'Waiting'],
  ['approved', 'Approved'],
  ['rejected', 'Rejected'],
]

/** What the address asks for. */
const asked = () => {
  const query = new URLSearchParams(location.search)
  return {
    form: query.get('form') ?? '',
    review: query.get('review') === '1' || !query.get('form'),
    here: query.get('here') === 'true',
  }
}

export default class CromboloFormEntriesElement extends UmbLitElement {
  static properties = {
    _asked: { state: true },
    _overview: { state: true },
    _libraryForms: { state: true },
    _library: { state: true },
    _entries: { state: true },
    _total: { state: true },
    _state: { state: true },
    _language: { state: true },
    _languages: { state: true },
    _search: { state: true },
    _includeSpam: { state: true },
    _notice: { state: true },
    _unavailable: { state: true },
    _busy: { state: true },
  }

  constructor() {
    super()
    this._libraryForms = []
    this._entries = undefined
    this.#reset()
  }

  #reset() {
    this._library = ''
    this._state = ''
    this._language = ''
    this._languages = []
    this._search = ''
    this._includeSpam = false
  }

  #follow = () => {
    if (!location.pathname.includes('/section/approvals/view/entries')) return
    const now = asked()
    const was = this._asked
    if (was && now.form === was.form && now.review === was.review && now.here === was.here) return
    this._asked = now
    this.#reset()
    this.#load()
  }

  connectedCallback() {
    super.connectedCallback()
    this._asked = asked()
    // Only for the filter and the names on entries: a failure leaves both out.
    listLibraryForms().then(
      (items) => {
        this._libraryForms = items
      },
      () => {},
    )
    entriesOverview().then(
      (overview) => {
        this._overview = overview
      },
      () => {},
    )
    this.#load()
    window.addEventListener('changestate', this.#follow)
    window.addEventListener('popstate', this.#follow)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    window.removeEventListener('changestate', this.#follow)
    window.removeEventListener('popstate', this.#follow)
  }

  async #load() {
    this._notice = ''
    this._unavailable = false
    const { form, review, here } = this._asked
    try {
      const page = review
        ? await entriesToReview({ take: 200 })
        : await formEntries(
            form,
            {
              state: this._state,
              language: this._language,
              library: this._library,
              search: this._search,
              includeSpam: this._includeSpam ? 'true' : '',
              take: 200,
            },
            here,
          )
      this._languages = page.languages ?? []
      this._entries = page.items ?? []
      this._total = page.total ?? 0
    } catch (error) {
      this._entries = []
      this._total = 0
      this._notice = error.message
      this._unavailable = error.unavailable === true
    }
  }

  async #setState(entry, state) {
    this._busy = entry.id
    try {
      await setEntryState(entry.id, state, this._asked.here)
      await this.#load()
    } catch (error) {
      this._notice = error.message
    } finally {
      this._busy = undefined
    }
  }

  async #remove(entry) {
    const sure = await ask(this, {
      headline: 'Delete this entry?',
      content: 'It cannot be undone.',
      confirmLabel: 'Delete',
    })
    if (!sure) return
    try {
      await deleteEntry(entry.id, this._asked.here)
      await this.#load()
    } catch (error) {
      this._notice = error.message
    }
  }

  get #mayReview() {
    return this._overview?.access?.manage === true
  }

  #headline() {
    const { form, review, here } = this._asked
    if (review) return 'Entries to review'
    const forms = (here ? this._overview?.sentHere?.forms : this._overview?.forms) ?? []
    const name = forms.find((item) => item.key === form)?.name ?? 'Entries'
    return here ? `${name}: sent here` : name
  }

  #filters() {
    if (this._asked.review) return nothing
    const options = entriesLibraryOptions(this._libraryForms, this._asked.form, this._library)
    const change = (name) => (event) => {
      this[name] = name === '_includeSpam' ? event.target.checked : event.target.value
      this.#load()
    }
    return html`<div class="filters">
      ${
        options.length > 0
          ? html`<uui-select label="Library form" .options=${options} @change=${change('_library')}></uui-select>`
          : nothing
      }
      <uui-select
        label="State"
        .options=${STATES.map(([value, name]) => ({ name, value, selected: value === this._state }))}
        @change=${change('_state')}></uui-select>
      ${
        this._languages.length > 1
          ? html`<uui-select
              label="Language"
              .options=${[['', 'Any language'], ...this._languages.map((l) => [l, l])].map(
                ([value, name]) => ({ name, value, selected: value === this._language }),
              )}
              @change=${change('_language')}></uui-select>`
          : nothing
      }
      <uui-input
        label="Search the answers"
        placeholder="Search the answers"
        .value=${this._search}
        @change=${change('_search')}></uui-input>
      <uui-toggle label="Include spam" .checked=${this._includeSpam} @change=${change('_includeSpam')}></uui-toggle>
      <uui-button
        class="csv"
        look="secondary"
        label="Export CSV"
        @click=${async () => {
          try {
            await downloadEntriesCsv(this._asked.form, this._asked.here)
          } catch (error) {
            this._notice = error.message
          }
        }}></uui-button>
    </div>`
  }

  #libraryName(key) {
    return this._libraryForms.find((item) => item.key === key)?.name ?? 'A deleted Library form'
  }

  #value(entry, value) {
    if (value.redacted) return html`<em>Withheld</em>`
    if (value.file)
      return value.values.map(
        (src) =>
          html`<a href=${entryFileUrl(entry.id, src, this._asked.here)} target="_blank" rel="noopener"
            >${src.split('/').pop()}</a
          > `,
      )
    return (value.labels ?? value.values).join(', ') || html`<em>Not answered</em>`
  }

  #entry(entry) {
    const shown = entryShown(entry)
    const busy = this._busy === entry.id
    return html`<div class="entry">
      <div class="meta">
        <strong>${new Date(entry.createDate).toLocaleString()}</strong>
        ${this._asked.review ? html`<span class="form">${entry.formName}</span>` : nothing}
        <span class="state">${shown.state}</span>
        ${this._languages.length > 1 && entry.culture ? html`<span class="language">${entry.culture}</span>` : nothing}
        ${entry.spam ? html`<span class="spam">Spam</span>` : nothing}
        ${entry.libraryKey ? html`<span class="library">${this.#libraryName(entry.libraryKey)}</span>` : nothing}
      </div>
      <dl>
        ${entry.values.map(
          (value) => html`<dt>${value.fieldAlias}</dt><dd>${this.#value(entry, value)}</dd>`,
        )}
      </dl>
      ${
        this.#mayReview
          ? html`<div class="actions">
              ${
                shown.approvable
                  ? html`<uui-button look="primary" label="Approve" ?disabled=${busy} @click=${() => this.#setState(entry, 'approved')}></uui-button>`
                  : nothing
              }
              ${
                shown.rejectable
                  ? html`<uui-button look="secondary" label="Reject" ?disabled=${busy} @click=${() => this.#setState(entry, 'rejected')}></uui-button>`
                  : nothing
              }
              <uui-button look="secondary" color="danger" label="Delete" ?disabled=${busy} @click=${() => this.#remove(entry)}></uui-button>
            </div>`
          : nothing
      }
    </div>`
  }

  #body() {
    if (this._entries === undefined) return html`<uui-loader></uui-loader>`
    if (this._unavailable)
      return html`<p class="notice" role="alert">${this._notice}</p>
        <uui-button look="secondary" label="Try again" @click=${() => this.#load()}></uui-button>`
    return html`
      ${this.#filters()}
      ${this._notice ? html`<p class="notice" role="alert">${this._notice}</p>` : nothing}
      ${
        this._entries.length === 0
          ? html`<p>${this._asked.review ? 'Nothing is waiting for review.' : 'Nothing to show.'}</p>`
          : html`<p>${this._total} entr${this._total === 1 ? 'y' : 'ies'}</p>
              ${repeat(
                this._entries,
                (entry) => entry.id,
                (entry) => this.#entry(entry),
              )}`
      }
    `
  }

  render() {
    return html`<uui-box headline=${this.#headline()}>${this.#body()}</uui-box>`
  }

  static styles = css`
    :host {
      display: block;
      padding: var(--uui-size-layout-1, 24px);
    }
    .filters {
      display: flex;
      gap: var(--uui-size-space-4, 12px);
      align-items: center;
      flex-wrap: wrap;
      margin-bottom: var(--uui-size-layout-1, 24px);
    }
    .entry {
      border-top: 1px solid var(--uui-color-border, #e5e5e5);
      padding: var(--uui-size-space-4, 12px) 0;
    }
    .meta {
      display: flex;
      gap: var(--uui-size-space-4, 12px);
      align-items: baseline;
    }
    .state,
    .library,
    .spam {
      font-size: var(--uui-type-small-size, 0.8rem);
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .spam {
      color: var(--uui-color-danger, #d42054);
    }
    dl {
      display: grid;
      grid-template-columns: minmax(8rem, 14rem) 1fr;
      gap: var(--uui-size-space-2, 6px) var(--uui-size-space-4, 12px);
      margin: var(--uui-size-space-4, 12px) 0;
    }
    dt {
      color: var(--uui-color-text-alt, #666);
    }
    dd {
      margin: 0;
    }
    .actions {
      display: flex;
      gap: var(--uui-size-space-4, 12px);
    }
    .notice {
      color: var(--uui-color-danger, #d42054);
    }
    .csv {
      margin-left: auto;
    }
  `
}

customElements.define('crombolo-form-entries', CromboloFormEntriesElement)

export { CromboloFormEntriesElement as element }
