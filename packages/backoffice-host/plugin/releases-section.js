/**
 * The Releases tab (stories 790 and 791), a section with a layout of its own: the releases, what
 * is scheduled and what was published, a release made in a view of its own, and one's page.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { actionButton } from './dialog-actions.js'
import { INBOX_CHANGED } from './inbox-count.js'
import { personOf } from './person.js'
import {
  addWorkspaces,
  Choosing,
  deleteRelease,
  memberLine,
  settleRelease,
  tagged,
  takeOut,
  unscheduleRelease,
} from './release-parts.js'
import { releasesApi } from './releases-client.js'
import { RELEASES_CHANGED } from './releases-count.js'
import {
  comingActions,
  comingTag,
  memberName,
  memberTag,
  publishedAbout,
  releaseAbout,
  releaseActions,
  releaseLines,
  releaseRows,
  releaseTag,
  scheduledAbout,
  scheduledRows,
  RELEASE_WORDS as WORDS,
} from './releases-model.js'
import {
  chosenRelease,
  releasesChanged,
  releasesHref,
  showReleases,
  watchReleases,
} from './releases-state.js'
import { WORKSPACES_CHANGED } from './workspace-client.js'
import { inWords, unschedule } from './workspace-go-live.js'
import { dayMoment, longMoment } from './workspace-go-live-model.js'
import './workspace-scheduling.js'
import {
  changeAddress,
  showChange,
  showWorkspace,
  workspaceAddress,
  workspacesChanged,
} from './workspaces-state.js'

const PAGE = 25

/** What tells the lists to be read again: a workspace approved elsewhere makes its release ready. */
const CHANGES = [WORKSPACES_CHANGED, RELEASES_CHANGED, INBOX_CHANGED]

export class CromboloReleasesSectionElement extends UmbLitElement {
  static properties = {
    _at: { state: true },
    _coming: { state: true },
    _published: { state: true },
    _release: { state: true },
    _missing: { state: true },
    _says: { state: true },
    _busy: { state: true },
    _name: { state: true },
    _nameSays: { state: true },
  }

  #stop
  #choosing
  #reads = 0
  #follow = () => this.#show()
  #again = () => this.#read()

  connectedCallback() {
    super.connectedCallback()
    this.#stop = watchReleases(this.#follow)
    window.addEventListener('changestate', this.#follow)
    for (const event of CHANGES) window.addEventListener(event, this.#again)
    this.#show()
  }

  disconnectedCallback() {
    this.#stop?.()
    window.removeEventListener('changestate', this.#follow)
    for (const event of CHANGES) window.removeEventListener(event, this.#again)
    super.disconnectedCallback()
  }

  #show() {
    if (!/\/section\/releases(\/|$)/.test(location.pathname)) return
    const at = chosenRelease(location.search)
    const moved = JSON.stringify(at) !== JSON.stringify(this._at)
    if (moved) {
      this._at = at
      this._says = ''
      this._release = undefined
      this._published = undefined
      this._missing = false
      if (at.view === 'new') this.#making(at.workspace)
    }
    void this.#read()
  }

  #making(workspace) {
    this._name = ''
    this._nameSays = ''
    this.#choosing = new Choosing({
      draw: () => this.requestUpdate(),
      ticked: workspace ? [workspace] : [],
    })
    this.#choosing.load().catch((error) => {
      this._says = error.message
    })
  }

  async #read() {
    const { view, key, page } = this._at ?? {}
    if (!view || view === 'new') return
    const read = ++this.#reads
    try {
      const answer = await (view === 'release'
        ? releasesApi.view(key)
        : view === 'published'
          ? releasesApi.published((page - 1) * PAGE, PAGE)
          : releasesApi.comingUp())
      if (read !== this.#reads) return
      if (view === 'release') this._release = answer
      else if (view === 'published') this._published = answer
      else this._coming = answer
    } catch (error) {
      if (read !== this.#reads) return
      this._missing = error.status === 404
      this._says = error.message
    }
  }

  async #does(work) {
    this._busy = true
    this._says = ''
    try {
      await work()
    } catch (error) {
      this._says = error.message
      void this.#read()
    } finally {
      this._busy = false
    }
  }

  async #create(event) {
    event.preventDefault()
    this._busy = true
    this._says = ''
    this._nameSays = ''
    try {
      const asked = await this.#choosing.asked(this)
      if (!asked) return
      const made = await releasesApi.create({ name: this._name, ...asked })
      workspacesChanged()
      showReleases({ key: made.key }, true)
    } catch (error) {
      if (error.status === 400 || /is already used$/.test(error.message))
        this._nameSays = error.message
      else this._says = inWords(error).message
    } finally {
      this._busy = false
    }
  }

  #rename(event) {
    const name = event.currentTarget.value.trim()
    if (!name || name === this._release.name) {
      event.currentTarget.value = this._release.name
      return
    }
    void this.#does(async () => {
      await releasesApi.rename(this._release.key, name)
      releasesChanged()
    })
  }

  #act(action, release) {
    const does = {
      unschedule: () => unscheduleRelease(release),
      settle: () => settleRelease(release),
      addWorkspace: () => addWorkspaces(this, release),
    }
    void this.#does(async () => does[action]())
  }

  #goes(to) {
    return (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.button) return
      event.preventDefault()
      showReleases(to)
    }
  }

  #link(to, words, className = '') {
    return html`<a
      class=${className}
      href=${releasesHref(to)}
      @click=${this.#goes(to)}
      >${words}</a
    >`
  }

  #wrong() {
    return this._says ? html`<p class="wrong" role="alert">${this._says}</p>` : nothing
  }

  /** Its time taken off here; the rest is done in *Scheduling*, on its own page. */
  #actOn(row, action) {
    const release = row.kind === 'release'
    if (action === 'unschedule')
      return release ? this.#act(action, row) : void this.#does(() => unschedule(row))
    if (release) showReleases({ key: row.key })
    else if (row.changeOnly) showChange(row.key)
    else showWorkspace(row.key, 'publish')
  }

  #named(row) {
    if (row.kind === 'release') return this.#link({ key: row.key }, row.name, 'name')
    const change = row.change ?? (row.changeOnly ? row.key : undefined)
    const href = change ? changeAddress(change) : row.key ? workspaceAddress(row.key) : ''
    return href
      ? html`<a class="name" href=${href}>${memberName(row)}</a>`
      : html`<strong>${memberName(row)}</strong>`
  }

  #ends(row) {
    return html`<span class="ends">
      ${tagged(comingTag(row))}
      ${comingActions(row).map(
        ({ action, label }) => html`<button
          type="button"
          class="act"
          aria-label=${`${label} ${memberName(row)}`}
          ?disabled=${this._busy}
          @click=${() => this.#actOn(row, action)}
        >
          ${label}
        </button>`,
      )}
    </span>`
  }

  #notPublished() {
    if (!this._coming) return nothing
    const rows = releaseRows(this._coming)
    if (rows.length === 0) return html`<p class="none">${WORDS.noReleases}</p>`
    return html`<ul>${rows.map(
      (row) => html`<li>
        <span class="words">${this.#named(row)}<span class="about">${releaseAbout(row)}</span></span>
        ${row.goLive ? html`<span class="who">${personOf(row.goLive.by)}</span>` : nothing}
        ${this.#ends(row)}
      </li>`,
    )}</ul>`
  }

  #scheduled() {
    if (!this._coming) return nothing
    const rows = scheduledRows(this._coming)
    if (rows.length === 0) return html`<p class="none">${WORDS.none}</p>`
    return html`<ul>${rows.map(
      (row) => html`<li>
        <time datetime=${row.goLive.at} title=${longMoment(row.goLive.at)}>${dayMoment(row.goLive.at)}</time>
        <span class="words">${this.#named(row)}<span class="about">${scheduledAbout(row)}</span></span>
        <span class="who">${personOf(row.goLive.by)}</span>
        ${this.#ends(row)}
      </li>`,
    )}</ul>`
  }

  #wasPublished() {
    if (!this._published) return nothing
    const { items, total } = this._published
    const pages = Math.ceil(total / PAGE)
    return html`${
      items.length === 0
        ? html`<p class="none">${WORDS.nonePublished}</p>`
        : html`<ul>
            ${items.map(
              (row) => html`<li>
                <span class="words">${this.#named(row)}<span class="about">${publishedAbout(row)}</span></span>
                ${row.publishedBy ? html`<span class="who">${personOf(row.publishedBy)}</span>` : nothing}
              </li>`,
            )}
          </ul>`
    }
    ${
      pages > 1
        ? html`<uui-pagination
            .current=${this._at.page}
            .total=${pages}
            @change=${(event) => showReleases({ published: event.target.current })}
          ></uui-pagination>`
        : nothing
    }`
  }

  #all(view) {
    const tab = (to, words, chosen) => html`<a
      href=${releasesHref(to)}
      aria-current=${chosen ? 'page' : nothing}
      @click=${this.#goes(to)}
      >${words}</a
    >`
    return html`<div class="card">
      <h1 class="unseen">${WORDS.releases}</h1>
      <div class="bar">
        <nav aria-label=${WORDS.releases}>
          ${tab({}, WORDS.releases, view === 'list')}
          ${tab({ scheduled: true }, WORDS.scheduled, view === 'scheduled')}
          ${tab({ published: 1 }, WORDS.published, view === 'published')}
        </nav>
        ${actionButton({ kind: 'primary', label: WORDS.new, onClick: () => showReleases({ making: true }) })}
      </div>
      ${this.#wrong()}
      ${view === 'published' ? this.#wasPublished() : view === 'scheduled' ? this.#scheduled() : this.#notPublished()}
    </div>`
  }

  #new() {
    const choosing = this.#choosing
    return html`${this.#link({}, WORDS.releases, 'back')}
      <h1>${WORDS.new}</h1>
      <form @submit=${this.#create}>
        <label class="field" for="name">${WORDS.name}</label>
        <input
          id="name"
          class=${this._nameSays ? 'name-in wrong' : 'name-in'}
          maxlength="255"
          autocomplete="off"
          aria-describedby="name-says"
          aria-invalid=${this._nameSays ? 'true' : 'false'}
          .value=${this._name ?? ''}
          @input=${(event) => {
            this._name = event.currentTarget.value
            this._nameSays = ''
          }}
        />
        <p id="name-says" class="wrong" role="alert">${this._nameSays ?? ''}</p>
        <h2 class="field">${WORDS.workspaces}</h2>
        ${choosing.list()} ${choosing.settling()}
        ${choosing.says ? html`<p class="wrong" role="alert">${choosing.says}</p>` : nothing}
        <div class="actions">
          <uui-button
            type="submit"
            look="primary"
            color="positive"
            label=${WORDS.create}
            ?disabled=${this._busy || !this._name?.trim()}
          ></uui-button>
          ${actionButton({ kind: 'secondary', label: WORDS.cancel, onClick: () => showReleases() })}
        </div>
      </form>`
  }

  #one() {
    const release = this._release
    const back = this.#link({}, WORDS.releases, 'back')
    if (!release) return this._missing ? back : nothing
    const open = release.state !== 'published'
    const about = releaseLines(release)
    const says = [about.line, ...about.warnings].some(Boolean)
    return html`${back}
      <article aria-label=${release.name}>
        <header>
          ${
            open
              ? html`<input
                  class="title"
                  aria-label=${WORDS.name}
                  maxlength="255"
                  .value=${release.name}
                  size=${Math.min(40, Math.max(8, release.name.length))}
                  @change=${this.#rename}
                />`
              : html`<h1 class="title">${release.name}</h1>`
          }
          ${tagged(releaseTag(release))}
          <span class="does">
            ${releaseActions(release).map(
              ({ action, label }, i) => html`<button
                type="button"
                class=${i === 0 && action !== 'addWorkspace' ? 'first' : ''}
                ?disabled=${this._busy}
                @click=${() => this.#act(action, release)}
              >
                ${label}
              </button>`,
            )}
          </span>
        </header>
        ${
          says
            ? html`<div class="says">
                ${about.line ? html`<div>${about.line}</div>` : nothing}
                ${about.warnings.map((line) => html`<div class="warning" role="status">${line}</div>`)}
                ${about.by ? html`<div class="about by">Published by ${personOf(about.by)}</div>` : nothing}
              </div>`
            : nothing
        }
        ${
          release.workspaces.length === 0
            ? html`<p class="none">${WORDS.empty}</p>`
            : html`<ul>
                ${release.workspaces.map(
                  (member) => html`<li>
                    <span class="words">
                      <strong>${memberName(member)}</strong>
                      <span class="about">${memberLine(member, open)}</span>
                    </span>
                    ${open ? tagged(memberTag(member)) : nothing}
                    ${
                      member.mayTakeOut
                        ? html`<button
                            type="button"
                            class="out"
                            aria-label=${`${WORDS.takeOut} ${memberName(member)}`}
                            ?disabled=${this._busy}
                            @click=${() => this.#does(() => takeOut(this, release, member))}
                          >
                            ${WORDS.takeOut}
                          </button>`
                        : nothing
                    }
                  </li>`,
                )}
              </ul>`
        }
      </article>
      <crombolo-scheduling .release=${release} .done=${() => this.#read()}></crombolo-scheduling>
      ${
        open && !['scheduled', 'cannot-publish'].includes(release.state)
          ? html`<div class="actions">
              ${actionButton({
                kind: 'danger',
                label: WORDS.delete,
                disabled: this._busy,
                onClick: () =>
                  this.#does(async () => {
                    if (await deleteRelease(this, release)) showReleases({}, true)
                  }),
              })}
            </div>`
          : nothing
      }`
  }

  render() {
    const { view } = this._at ?? {}
    return html`<umb-section-main>
      <div class="page">
        ${view === 'new' ? this.#new() : view === 'release' ? this.#one() : this.#all(view)}
        ${view === 'new' || view === 'release' ? this.#wrong() : nothing}
      </div>
    </umb-section-main>`
  }

  static styles = css`
    :host {
      flex: 1 1 auto;
      height: 100%;
      display: flex;
    }
    umb-section-main {
      flex: 1 1 auto;
    }
    .page {
      box-sizing: border-box;
      max-width: 1000px;
      padding: var(--uui-size-layout-1) var(--uui-size-layout-2);
    }
    h1 {
      margin: 0;
      font-size: 22px;
      font-weight: 700;
    }
    h2 {
      margin: var(--uui-size-space-6) 0 var(--uui-size-space-2);
      font-size: 15px;
      font-weight: 700;
    }
    a {
      color: var(--uui-color-interactive-emphasis);
      font-weight: 700;
    }
    .back {
      display: inline-flex;
      align-items: center;
      min-height: 44px;
    }
    .card {
      overflow: hidden;
      border: 1px solid var(--uui-color-border);
      border-radius: 12px;
      background: var(--uui-color-surface);
    }
    .unseen {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
    .bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--uui-size-space-3) var(--uui-size-space-4);
      padding: 12px 24px;
    }
    .bar nav {
      display: flex;
      gap: 20px;
    }
    .bar nav a {
      display: inline-flex;
      align-items: center;
      min-height: 38px;
      border-bottom: 3px solid transparent;
      color: var(--uui-color-text-alt);
      text-decoration: none;
    }
    .bar nav a[aria-current] {
      border-color: var(--uui-color-current);
      color: var(--uui-color-text);
    }
    .card h2 {
      margin: 0;
      padding: 8px 24px;
      border-top: 1px solid var(--uui-color-divider);
      background: var(--uui-color-surface-alt);
      color: var(--uui-color-text-alt);
    }
    .card li {
      flex-wrap: wrap;
      justify-content: flex-end;
      padding: 14px 24px;
      border-top: 1px solid var(--uui-color-divider);
      border-bottom: 0;
    }
    .card .words {
      flex: 1 1 260px;
    }
    time {
      flex: 0 0 130px;
    }
    crombolo-scheduling {
      margin-top: var(--uui-size-space-5);
    }
    .who {
      flex: 0 1 220px;
      min-width: 0;
    }
    .card .about {
      font-size: 13px;
    }
    .card .name {
      align-self: flex-start;
      color: var(--uui-color-text);
      text-decoration: none;
    }
    .card .name:is(:hover, :focus-visible) {
      text-decoration: underline;
    }
    .card .none {
      margin: 0;
      padding: 20px 24px 28px;
    }
    .card p.wrong {
      padding: 0 24px 12px;
    }
    .ends {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: flex-end;
      gap: 10px;
    }
    .act {
      min-height: 44px;
      padding: 0 22px;
      border: 1px solid var(--uui-color-border-standalone);
      border-radius: 999px;
      background: var(--uui-color-surface);
      color: var(--uui-color-text);
      font: inherit;
      font-weight: 700;
      cursor: pointer;
    }
    .act:focus-visible {
      outline: 2px solid var(--uui-color-focus);
      outline-offset: 2px;
    }
    uui-pagination {
      display: block;
      padding: var(--uui-size-space-4) 24px;
      border-top: 1px solid var(--uui-color-divider);
    }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li,
    .tick {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-4);
      min-height: 44px;
      padding: var(--uui-size-space-4) 0;
      border-bottom: 1px solid var(--uui-color-divider);
    }
    .ticks {
      border-top: 1px solid var(--uui-color-divider);
    }
    .words {
      flex: 1 1 auto;
      display: flex;
      flex-direction: column;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .words span,
    .about,
    .none,
    .in,
    legend {
      color: var(--uui-color-text-alt);
    }
    .tag {
      flex: none;
      padding: 3px 12px;
      border-radius: 999px;
      font-size: 13px;
      font-weight: 700;
      white-space: nowrap;
    }
    .field {
      display: block;
      margin: var(--uui-size-space-5) 0 var(--uui-size-space-2);
      font-size: 15px;
      font-weight: 700;
    }
    .name-in {
      box-sizing: border-box;
      width: min(420px, 100%);
      min-height: 44px;
      padding: 0 12px;
      border: 1px solid var(--uui-color-border-standalone);
      border-radius: 8px;
      background: var(--uui-color-surface);
      color: inherit;
      font: inherit;
    }
    .name-in.wrong {
      border-color: var(--uui-color-danger);
    }
    p.wrong {
      margin: var(--uui-size-space-2) 0 0;
      color: var(--uui-color-danger-standalone);
      font-weight: 700;
    }
    p.wrong:empty {
      display: none;
    }
    .tick {
      cursor: pointer;
    }
    .tick.held {
      cursor: default;
      color: var(--uui-color-text-alt);
    }
    input:is([type='checkbox'], [type='radio']) {
      flex: none;
      width: 20px;
      height: 20px;
      margin: 0;
      accent-color: var(--uui-color-positive);
    }
    .count {
      display: block;
      margin: var(--uui-size-space-5) 0 var(--uui-size-space-3);
    }
    fieldset {
      min-width: 0;
      margin: 0 0 var(--uui-size-space-5);
      padding: 0;
      border: 0;
    }
    legend {
      padding: 0 0 10px;
    }
    legend strong {
      color: var(--uui-color-text);
    }
    .sides {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
      gap: 10px;
    }
    .choice {
      display: grid;
      align-content: start;
      gap: 4px;
      padding: 10px 14px;
      border: 1px solid var(--uui-color-border);
      border-radius: 8px;
      cursor: pointer;
    }
    .choice:has(input:checked) {
      border-color: var(--uui-color-positive);
      box-shadow: inset 0 0 0 1px var(--uui-color-positive);
    }
    .choice .name {
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 32px;
    }
    .choice .value,
    .choice pre {
      margin: 0;
      max-height: 12rem;
      overflow: auto;
      overflow-wrap: anywhere;
    }
    .warning {
      padding: var(--uui-size-space-3) var(--uui-size-space-4);
      border-radius: 8px;
      background: #fdf1d6;
      color: #5c4600;
    }
    fieldset .warning {
      margin-top: 10px;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--uui-size-space-3);
      margin-top: var(--uui-size-space-5);
    }
    article {
      overflow: hidden;
      border: 1px solid var(--uui-color-border);
      border-radius: 12px;
      background: var(--uui-color-surface);
    }
    header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
      min-height: 44px;
      padding: 10px 20px;
      background: #4a2c1f;
      color: #fff;
    }
    .title {
      min-width: 0;
      max-width: 100%;
      padding: 6px 8px;
      border: 1px solid transparent;
      border-radius: 6px;
      background: transparent;
      color: inherit;
      font: inherit;
      font-size: 15px;
      font-weight: 700;
    }
    input.title:is(:hover, :focus) {
      border-color: #fff;
    }
    .does {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin-left: auto;
    }
    .does button {
      min-height: 44px;
      padding: 0 22px;
      border: 1px solid #cdb9ac;
      border-radius: 999px;
      background: transparent;
      color: #fff;
      font: inherit;
      font-weight: 700;
      cursor: pointer;
    }
    .does button.first {
      border-color: #fff;
      background: #fff;
      color: #2e1a11;
    }
    .does button:focus-visible {
      outline: 2px solid #fff;
      outline-offset: 2px;
    }
    button:disabled {
      opacity: 0.6;
      cursor: default;
    }
    article ul,
    article .none,
    .says {
      margin: 0;
      padding: 0 20px;
    }
    article .none {
      padding: 16px 20px;
    }
    .says {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-2);
      padding: 14px 20px;
      border-bottom: 1px solid var(--uui-color-divider);
    }
    article li:last-child {
      border-bottom: 0;
    }
    .out {
      min-height: 44px;
      padding: 0;
      border: 0;
      background: none;
      color: var(--uui-color-interactive-emphasis);
      font: inherit;
      font-weight: 700;
      text-decoration: underline;
      cursor: pointer;
    }
  `
}

customElements.define('crombolo-releases-section', CromboloReleasesSectionElement)

export { CromboloReleasesSectionElement as element }
