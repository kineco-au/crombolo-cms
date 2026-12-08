/**
 * The tree beside Live Content and Live Media (story 546): the person's roots on the live
 * site, each level read as it is opened, 50 at a time with Load more, and a box that finds
 * items by name. Each row opens the item on the live side; nothing in it changes anything.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import {
  emptyLevel,
  findRead,
  levelPath,
  livePath,
  moreToLoad,
  nextQuery,
  treeTag,
  withPage,
} from './live-items.js'
import { readLive, tellProblem } from './live-reads.js'

const ROOTS = ''
const FIND_AFTER_MS = 300

const href = (path) => new URL(path, document.baseURI).pathname

export class CromboloLiveTreeElement extends UmbLitElement {
  static properties = {
    kind: { type: String },
    current: { type: String },
    _levels: { state: true },
    _open: { state: true },
    _words: { state: true },
    _found: { state: true },
  }

  #finding
  #roots

  constructor() {
    super()
    this.kind = 'content'
    this._levels = new Map()
    this._open = new Set()
    this._words = ''
    this._found = undefined
  }

  willUpdate(changed) {
    if (!changed.has('kind')) return
    this._levels = new Map()
    this._open = new Set()
    this._found = undefined
    this._words = ''
    this.#roots = this.#read(ROOTS)
  }

  #level(parent) {
    return this._levels.get(parent) ?? emptyLevel()
  }

  #set(parent, level) {
    this._levels = new Map(this._levels).set(parent, level)
  }

  async #read(parent) {
    const level = this.#level(parent)
    if (level.loading) return
    this.#set(parent, { ...level, loading: true, failed: false })
    try {
      const answer = await readLive(
        levelPath(this.kind, parent || undefined),
        nextQuery(parent || undefined, level),
      )
      this.#set(parent, withPage(level, answer))
    } catch (problem) {
      this.#set(parent, { ...level, loading: false, failed: true })
      tellProblem(this, problem)
    }
  }

  #toggle(key, open) {
    const next = new Set(this._open)
    if (open) {
      next.add(key)
      if (!this._levels.has(key)) this.#read(key)
    } else next.delete(key)
    this._open = next
  }

  /** Opens the levels down to an item, where they are in the tree. */
  async reveal(chain) {
    await this.#roots
    for (const key of chain ?? []) {
      const shown = [...this._levels.values()].some((level) =>
        level.items.some((item) => item.key === key),
      )
      if (!shown) continue
      if (!this._levels.has(key)) await this.#read(key)
      this._open = new Set(this._open).add(key)
    }
  }

  #find(words) {
    this._words = words
    clearTimeout(this.#finding)
    if (!words.trim()) {
      this._found = undefined
      return
    }
    this.#finding = setTimeout(async () => {
      const { path, query } = findRead(this.kind, words.trim())
      try {
        const answer = await readLive(path, query)
        if (this._words === words) this._found = answer?.items ?? []
      } catch (problem) {
        if (this._words === words) this._found = []
        tellProblem(this, problem)
      }
    }, FIND_AFTER_MS)
  }

  #icon(item) {
    return item.type?.icon ?? (this.kind === 'media' ? 'icon-picture' : 'icon-document')
  }

  #item(item, nested = true) {
    const open = nested && this._open.has(item.key)
    const tag = treeTag(item)
    return html`<uui-menu-item
      label=${item.name}
      href=${href(livePath(this.kind, item.key))}
      ?active=${item.key === this.current}
      .hasChildren=${nested && item.hasChildren === true}
      .showChildren=${open}
      @show-children=${() => this.#toggle(item.key, true)}
      @hide-children=${() => this.#toggle(item.key, false)}
    >
      <umb-icon slot="icon" name=${this.#icon(item)}></umb-icon>
      <span slot="label" class=${item.published === false ? 'name unpublished' : 'name'}
        >${item.name}${tag ? html`<span class="tag">${tag}</span>` : nothing}</span
      >
      ${open ? this.#rows(item.key) : nothing}
    </uui-menu-item>`
  }

  #rows(parent) {
    const level = this.#level(parent)
    return html`${level.items.map((item) => this.#item(item))}
    ${
      level.loading
        ? html`<uui-loader-bar></uui-loader-bar>`
        : moreToLoad(level)
          ? html`<uui-button
              class="more"
              look="placeholder"
              label="Load more"
              @click=${() => this.#read(parent)}
            ></uui-button>`
          : nothing
    }`
  }

  render() {
    const found = this._found
    return html`<h3>${this.kind === 'media' ? 'Media' : 'Content'}</h3>
      <div class="find">
        <uui-input
          type="search"
          label="Find"
          placeholder="Find"
          .value=${this._words}
          @input=${(event) => this.#find(event.target.value ?? '')}
        ></uui-input>
      </div>
      <uui-menu-item-list>
        ${
          found
            ? found.length > 0
              ? found.map((item) => this.#item(item, false))
              : html`<p class="none">Nothing found</p>`
            : this.#rows(ROOTS)
        }
      </uui-menu-item-list>`
  }

  static styles = css`
    h3 {
      display: flex;
      align-items: center;
      height: var(--umb-header-layout-height);
      margin: 0;
      padding: var(--uui-size-4) var(--uui-size-8);
      box-sizing: border-box;
      font-size: 14px;
    }
    .find {
      padding: 0 var(--uui-size-8) var(--uui-size-4);
    }
    .find uui-input {
      width: 100%;
    }
    .name {
      display: inline-flex;
      align-items: baseline;
      gap: var(--uui-size-space-3);
      min-width: 0;
    }
    .unpublished {
      color: var(--uui-color-text-alt);
    }
    .tag {
      font-size: 11px;
      color: var(--uui-color-text-alt);
      white-space: nowrap;
    }
    .more {
      display: block;
      margin: var(--uui-size-2) var(--uui-size-8);
    }
    .none {
      margin: 0;
      padding: var(--uui-size-2) var(--uui-size-8);
      color: var(--uui-color-text-alt);
      font-size: 13px;
    }
  `
}

customElements.define('crombolo-live-tree', CromboloLiveTreeElement)
