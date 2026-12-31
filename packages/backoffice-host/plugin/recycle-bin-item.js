/**
 * Story 1154: what the screen of an item in the recycle bin says: at its top (`crombolo-bin-facts`,
 * in `screen-banner.js`) when it was deleted, by whom, what it was in and when it goes, and below its
 * content (`crombolo-screen-foot`, the place the fork gives) what was deleted with it.
 */
import { UMB_CURRENT_USER_CONTEXT } from '@umbraco-cms/backoffice/current-user'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { personOf } from './person.js'
import { binFacts, BIN_WORDS as WORDS, wentRows } from './recycle-bin-list-model.js'
import { CromboloBinWatcher } from './recycle-bin-watch.js'
import { tagged } from './release-parts.js'
import { changeAddress } from './workspaces-state.js'

const card = css`
  section {
    margin: var(--uui-size-layout-1);
    overflow: hidden;
    border: 1px solid var(--uui-color-border);
    border-radius: 14px;
    background: var(--uui-color-surface);
  }
  a {
    color: var(--uui-color-interactive-emphasis);
  }
`

export class CromboloBinFactsElement extends UmbLitElement {
  static properties = { _item: { state: true }, _me: { state: true } }

  constructor() {
    super()
    new CromboloBinWatcher(this, (item) => {
      this._item = item
    })
    this.consumeContext(UMB_CURRENT_USER_CONTEXT, (user) => {
      this.observe(user?.currentUser, (person) => {
        this._me = person?.unique
      })
    })
  }

  #says({ says, by, path }, change) {
    if (path) return html`<a href=${path}>${says}</a>`
    return html`<span>${says}</span>${by ? html`<span>by</span>${personOf(by)}` : nothing}${change ? html`<a href=${changeAddress(change)}>${WORDS.change}</a>` : nothing}`
  }

  render() {
    if (!this._item) return nothing
    const { tags, facts, change } = binFacts(this._item, { me: this._me })
    return html`<section aria-label=${WORDS.binned}>
      <div class="tags">${tags.map(tagged)}</div>
      <dl>
        ${facts.map(
          (fact) => html`<div>
            <dt>${fact.label}</dt>
            <dd>${this.#says(fact, fact.label === 'Deleted' ? change : undefined)}</dd>
          </div>`,
        )}
      </dl>
    </section>`
  }

  static styles = [
    card,
    css`
      section {
        padding: 16px 20px;
      }
      .tags {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }
      .tag {
        padding: 3px 12px;
        border-radius: 999px;
        font-size: 13px;
        font-weight: 700;
      }
      dl {
        display: grid;
        gap: 8px;
        margin: 14px 0 0;
      }
      dl > div {
        display: grid;
        grid-template-columns: 9rem minmax(0, 1fr);
        gap: 12px;
      }
      dt {
        color: var(--uui-color-text-alt);
      }
      dd {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 8px;
        min-width: 0;
        margin: 0;
        overflow-wrap: anywhere;
      }
    `,
  ]
}

if (!customElements.get('crombolo-bin-facts'))
  customElements.define('crombolo-bin-facts', CromboloBinFactsElement)

/** The foot of a screen; it `shows` while it says something, and the fork then ends the content above it. */
export class CromboloScreenFootElement extends UmbLitElement {
  static properties = {
    entityType: { attribute: false },
    unique: { attribute: false },
    shows: { type: Boolean, reflect: true },
    _item: { state: true },
  }

  constructor() {
    super()
    new CromboloBinWatcher(this, (item) => {
      this._item = item
      this.shows = Boolean(item && item.went.length + item.wentHidden > 0)
    })
  }

  render() {
    if (!this.shows) return nothing
    const { rows, more } = wentRows(this._item)
    return html`<section aria-labelledby="with">
      <h2 id="with">${WORDS.with}</h2>
      <ul>
        ${rows.map(
          ({ name, noun, path }) => html`<li>
            <strong>${name}</strong><span class="quiet">${noun}</span
            ><a href=${path} aria-label=${`${WORDS.open} ${name}`}>${WORDS.open}</a>
          </li>`,
        )}
        ${more ? html`<li class="quiet">${more}</li>` : nothing}
      </ul>
    </section>`
  }

  static styles = [
    card,
    css`
      :host {
        display: block;
      }
      h2 {
        margin: 0;
        padding: 12px 20px;
        font-size: inherit;
        font-weight: 700;
      }
      ul {
        margin: 0;
        padding: 0;
        list-style: none;
      }
      li {
        display: flex;
        align-items: center;
        gap: 20px;
        min-height: 44px;
        padding: 4px 20px;
        border-top: 1px solid var(--uui-color-divider);
      }
      strong {
        flex: 1;
        min-width: 0;
        overflow-wrap: anywhere;
      }
      .quiet {
        color: var(--uui-color-text-alt);
      }
    `,
  ]
}

if (!customElements.get('crombolo-screen-foot'))
  customElements.define('crombolo-screen-foot', CromboloScreenFootElement)
