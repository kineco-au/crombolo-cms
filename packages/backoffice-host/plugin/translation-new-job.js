/**
 * New translation job (story 600): a view under Translations, with Options (where it goes, the
 * languages, whom it is shared with, what to send) and Pages (a tree to tick pages in, beside
 * what is chosen). Send makes the jobs and goes to the list with the first open.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { umbOpenModal } from '@umbraco-cms/backoffice/modal'
import { readJobs, sendJobs } from './translation-client.js'
import {
  languagesFor,
  newJobStart,
  orderFrom,
  pageName,
  startingShares,
  tick,
  translationsPath,
  withShares,
} from './translation-model.js'
import { leaveNewJob, showSent } from './translation-nav.js'

const root = () =>
  (document.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(/\/$/, '')

const sectionHere = () => /\/section\/([^/]+)/.exec(location.pathname)?.[1] ?? 'content'

const TREE_PAGE = 500

export default class CromboloTranslationNewJobElement extends UmbLitElement {
  static properties = {
    start: { attribute: false },
    _found: { state: true },
    _tab: { state: true },
    _via: { state: true },
    _to: { state: true },
    _shares: { state: true },
    _all: { state: true },
    _allDictionary: { state: true },
    _dictionary: { state: true },
    _pages: { state: true },
    _names: { state: true },
    _descendants: { state: true },
    _tree: { state: true },
    _open: { state: true },
    _busy: { state: true },
    _message: { state: true },
  }

  #section = sectionHere()
  #sharesChosen = false
  #started

  constructor() {
    super()
    this._tab = 'options'
    this._via = 'file'
    this._to = []
    this._shares = []
    this._all = false
    this._allDictionary = false
    this._dictionary = []
    this._pages = []
    this._names = new Map()
    this._descendants = false
    this._tree = new Map()
    this._open = new Set()
    this._busy = false
    this._message = ''
  }

  connectedCallback() {
    super.connectedCallback()
    readJobs().then(
      (found) => {
        this._found = found
        if (found.service) this._via = 'service'
        const offered = this.#offered
        if (offered.length === 1) this.#setLanguages([offered[0].isoCode])
        this.#namePages(this._pages)
        return this.#children('')
      },
      (error) => {
        this._message = error.message
      },
    )
  }

  willUpdate(changed) {
    if (!changed.has('start') || this.start === this.#started) return
    this.#started = this.start
    const { pages, dictionary } = newJobStart(this.start?.kind, this.start?.keys)
    this._pages = pages
    this.#namePages(pages)
    this.#nameDictionary(dictionary)
  }

  get #languages() {
    return (this._found?.languages ?? []).filter((language) => language.mayEdit)
  }

  get #offered() {
    return languagesFor(this.#languages, this._found?.service ?? null, this._via)
  }

  get #fromList() {
    return this._dictionary.length === 0 && !this.start?.kind
  }

  get #order() {
    return orderFrom({
      pages: this._pages,
      dictionary: this._dictionary.map((item) => item.key),
      allDictionary: this._allDictionary,
      descendants: this._descendants,
      to: this._to,
      all: this._all,
      via: this._via,
      share: this._shares,
    })
  }

  #setLanguages(to) {
    this._to = to
    if (!this.#sharesChosen) this._shares = startingShares(this._found?.sharing, to)
  }

  #choose(via) {
    this._via = via
    const offered = new Set(this.#offered.map((language) => language.isoCode))
    this.#setLanguages(this._to.filter((iso) => offered.has(iso)))
  }

  async #namePages(keys) {
    if (keys.length === 0 || !this._found) return
    const { UmbDocumentItemRepository } = await import('@umbraco-cms/backoffice/document')
    const { data } = await new UmbDocumentItemRepository(this).requestItems(keys)
    const names = new Map(this._names)
    for (const item of data ?? []) names.set(item.unique, pageName(item, this._found?.source))
    this._names = names
  }

  async #nameDictionary(keys) {
    if (keys.length === 0) return
    this._dictionary = keys.map((key) => ({ key, name: '' }))
    const { UmbDictionaryItemRepository } = await import('@umbraco-cms/backoffice/dictionary')
    const { data } = await new UmbDictionaryItemRepository(this).requestItems(keys)
    const names = new Map((data ?? []).map((item) => [item.unique, item.name]))
    this._dictionary = keys.map((key) => ({ key, name: names.get(key) ?? '' }))
  }

  /** The pages below one, or at the root for `''`, read once. */
  async #children(parent) {
    if (this._tree.has(parent)) return
    const { UmbDocumentTreeRepository } = await import('@umbraco-cms/backoffice/document')
    const tree = new UmbDocumentTreeRepository(this)
    const paging = { skip: 0, take: TREE_PAGE }
    const { data } = parent
      ? await tree.requestTreeItemsOf({
          parent: { unique: parent, entityType: 'document' },
          paging,
        })
      : await tree.requestTreeRootItems({ paging })
    const items = (data?.items ?? []).filter((item) => !item.isTrashed)
    this._tree = new Map(this._tree).set(parent, items)
    const names = new Map(this._names)
    for (const item of items) names.set(item.unique, pageName(item, this._found?.source))
    this._names = names
  }

  #toggle(key) {
    const open = new Set(this._open)
    if (open.has(key)) open.delete(key)
    else {
      open.add(key)
      this.#children(key)
    }
    this._open = open
  }

  async #people() {
    const { UMB_USER_PICKER_MODAL, UmbUserItemRepository } = await import(
      '@umbraco-cms/backoffice/user'
    )
    const picked = await umbOpenModal(this, UMB_USER_PICKER_MODAL, {
      data: { multiple: true },
    }).catch(() => undefined)
    const keys = picked?.selection?.filter(Boolean) ?? []
    if (keys.length === 0) return
    const { data } = await new UmbUserItemRepository(this).requestItems(keys)
    this.#share((data ?? []).map((user) => ({ kind: 'user', key: user.unique, name: user.name })))
  }

  async #groups() {
    const { UMB_USER_GROUP_PICKER_MODAL, UmbUserGroupItemRepository } = await import(
      '@umbraco-cms/backoffice/user-group'
    )
    const picked = await umbOpenModal(this, UMB_USER_GROUP_PICKER_MODAL, {
      data: { multiple: true },
    }).catch(() => undefined)
    const keys = picked?.selection?.filter(Boolean) ?? []
    if (keys.length === 0) return
    const { data } = await new UmbUserGroupItemRepository(this).requestItems(keys)
    this.#share(
      (data ?? []).map((group) => ({ kind: 'group', key: group.unique, name: group.name })),
    )
  }

  #share(added) {
    this.#sharesChosen = true
    this._shares = withShares(this._shares, added)
  }

  #unshare(share) {
    this.#sharesChosen = true
    this._shares = this._shares.filter((s) => !(s.kind === share.kind && s.key === share.key))
  }

  async #send() {
    const order = this.#order
    if (!order) return
    this._busy = true
    this._message = ''
    try {
      const sent = await sendJobs(order)
      showSent(this.#section, sent.jobs[0]?.id, sent.skipped)
    } catch (error) {
      this._message = error.message
    } finally {
      this._busy = false
    }
  }

  #check(label, checked, change) {
    return html`<uui-checkbox
      label=${label}
      ?checked=${checked}
      @change=${(event) => change(event.target.checked)}
      >${label}</uui-checkbox
    >`
  }

  #options() {
    if (!this._found) return this._message ? nothing : html`<uui-loader></uui-loader>`
    if (this.#languages.length === 0) return html`<p>You do not work in another language.</p>`
    const service = this._found.service
    return html`<div class="grid">
      <div class="column">
        ${
          service
            ? html`<uui-box headline="Send to">
                <uui-radio-group
                  .value=${this._via}
                  @change=${(event) => this.#choose(event.target.value)}>
                  <uui-radio value="service" label=${service.name}></uui-radio>
                  <uui-radio value="file" label="A file"></uui-radio>
                </uui-radio-group>
              </uui-box>`
            : nothing
        }
        <uui-box headline="What to send">
          ${this.#check('Include text with up to date translation', this._all, (on) => {
            this._all = on
          })}
          ${this._dictionary.map((item) =>
            this.#check(item.name || 'Dictionary item', true, (on) => {
              if (!on) this._dictionary = this._dictionary.filter((d) => d.key !== item.key)
            }),
          )}
          ${
            this.#fromList
              ? this.#check('The whole dictionary', this._allDictionary, (on) => {
                  this._allDictionary = on
                })
              : nothing
          }
        </uui-box>
      </div>
      <div class="column">
        <uui-box headline="Languages">
          ${this.#offered.map((language) =>
            this.#check(language.name, this._to.includes(language.isoCode), (on) =>
              this.#setLanguages(
                on
                  ? [...this._to, language.isoCode]
                  : this._to.filter((iso) => iso !== language.isoCode),
              ),
            ),
          )}
        </uui-box>
        <uui-box headline="Share with">
          <div class="shares">
            ${this._shares.map(
              (share) => html`<uui-tag look="secondary">
                ${share.name}
                <uui-button
                  compact
                  look="placeholder"
                  label=${`Remove ${share.name}`}
                  @click=${() => this.#unshare(share)}
                  >×</uui-button
                >
              </uui-tag>`,
            )}
            <uui-button look="outline" label="Choose" popovertarget="choose-share"></uui-button>
            <uui-popover-container id="choose-share" placement="bottom-start">
              <umb-popover-layout>
                <uui-menu-item label="People" @click-label=${() => this.#pick(() => this.#people())}>
                  <umb-icon slot="icon" name="icon-user"></umb-icon>
                </uui-menu-item>
                <uui-menu-item
                  label="User groups"
                  @click-label=${() => this.#pick(() => this.#groups())}>
                  <umb-icon slot="icon" name="icon-users"></umb-icon>
                </uui-menu-item>
              </umb-popover-layout>
            </uui-popover-container>
          </div>
        </uui-box>
      </div>
    </div>`
  }

  #follow = (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
    event.preventDefault()
    history.pushState(null, '', event.currentTarget.href)
  }

  #pick(run) {
    this.renderRoot.querySelector('#choose-share')?.hidePopover?.()
    run().catch((error) => {
      this._message = error.message
    })
  }

  #branch(parent) {
    const items = this._tree.get(parent)
    if (!items) return html`<uui-loader></uui-loader>`
    return html`<ul>
      ${items.map((item) => {
        const open = this._open.has(item.unique)
        const name = this._names.get(item.unique) ?? ''
        return html`<li>
          <div class="node">
            ${
              item.hasChildren
                ? html`<uui-button
                    compact
                    look="placeholder"
                    label=${`${open ? 'Close' : 'Open'} ${name}`}
                    aria-expanded=${open ? 'true' : 'false'}
                    @click=${() => this.#toggle(item.unique)}
                    ><uui-symbol-expand ?open=${open}></uui-symbol-expand
                  ></uui-button>`
                : html`<span class="spacer"></span>`
            }
            ${this.#check(name, this._pages.includes(item.unique), (on) => {
              this._pages = tick(this._pages, item.unique, on)
            })}
          </div>
          ${open ? this.#branch(item.unique) : nothing}
        </li>`
      })}
    </ul>`
  }

  #pagesTab() {
    return html`<div class="grid">
      <uui-box headline="Pages">
        <div class="tree">${this.#branch('')}</div>
        ${this.#check('Include the pages below those chosen', this._descendants, (on) => {
          this._descendants = on
        })}
      </uui-box>
      <uui-box headline="Chosen">
        <ul class="chosen">
          ${this._pages.map((key) => html`<li>${this._names.get(key) ?? ''}</li>`)}
        </ul>
      </uui-box>
    </div>`
  }

  render() {
    const list = `${root()}/${translationsPath(this.#section)}`
    return html`<div class="view">
      <nav aria-label="Where you are">
        <a href=${list} @click=${this.#follow}>Translations</a> ›
      </nav>
      <h1>New translation job</h1>
      <uui-tab-group>
        <uui-tab
          label="Options"
          ?active=${this._tab === 'options'}
          @click=${() => {
            this._tab = 'options'
          }}
          >Options</uui-tab
        >
        <uui-tab
          label="Pages"
          ?active=${this._tab === 'pages'}
          @click=${() => {
            this._tab = 'pages'
          }}
          >Pages <span class="count">${this._pages.length}</span></uui-tab
        >
      </uui-tab-group>
      ${this._tab === 'pages' ? this.#pagesTab() : this.#options()}
      ${this._message ? html`<p class="problem" role="alert">${this._message}</p>` : nothing}
    </div>
    <div class="bar">
      <uui-button
        look="secondary"
        label="Cancel"
        @click=${() => leaveNewJob(this.#section)}></uui-button>
      <uui-button
        look="primary"
        label="Send"
        ?disabled=${this._busy || !this.#order}
        @click=${() => this.#send()}></uui-button>
    </div>`
  }

  static styles = css`
    :host {
      display: flex;
      flex-direction: column;
      min-height: 100%;
    }
    .view {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-5, 18px);
      width: 100%;
      max-width: 1000px;
      box-sizing: border-box;
      margin: 0 auto;
      padding: var(--uui-size-layout-1);
    }
    nav a {
      color: var(--uui-color-interactive);
      font-weight: 700;
      text-decoration: none;
    }
    h1 {
      margin: 0;
      font-size: var(--uui-type-h3-size);
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--uui-size-space-5, 18px);
      align-items: start;
    }
    .column {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-5, 18px);
      min-width: 0;
    }
    uui-checkbox {
      display: block;
      padding: var(--uui-size-space-2, 6px) 0;
    }
    uui-radio-group {
      display: flex;
      flex-wrap: wrap;
      gap: var(--uui-size-space-4, 12px);
    }
    .shares {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--uui-size-space-3, 9px);
    }
    .tree ul,
    .chosen {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .tree ul ul {
      padding-left: var(--uui-size-space-6, 24px);
    }
    .node {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-2, 6px);
    }
    .spacer {
      display: inline-block;
      width: var(--uui-size-10, 30px);
    }
    .chosen li {
      padding: var(--uui-size-space-2, 6px) 0;
      border-bottom: 1px solid var(--uui-color-divider);
    }
    .count {
      margin-left: var(--uui-size-space-1, 3px);
      padding: 0 var(--uui-size-space-3, 9px);
      border-radius: 999px;
      background: var(--uui-color-surface-alt);
      font-size: var(--uui-type-small-size);
      font-weight: 700;
    }
    .problem {
      color: var(--uui-color-danger-standalone);
    }
    .bar {
      position: sticky;
      bottom: 0;
      margin-top: auto;
      display: flex;
      justify-content: flex-end;
      gap: var(--uui-size-space-3, 9px);
      padding: var(--uui-size-space-4, 12px) var(--uui-size-layout-1);
      background: var(--uui-color-surface);
      border-top: 1px solid var(--uui-color-divider);
    }
  `
}

customElements.define('crombolo-translation-new-job', CromboloTranslationNewJobElement)
