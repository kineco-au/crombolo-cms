/**
 * Content types in Components (stories 500, 522): one row, closed until opened, holding
 * page types, block types and compositions together by name, each with its kind's icon,
 * and the folders they share. A folder is a real folder beside the site's templates; a
 * type moved takes its files with it. Where nothing can change, nothing is offered.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { actionButtons } from './dialog-actions.js'
import { url } from './tree-parts.js'
import { askNewContentType } from './type-create.js'
import {
  CHANGEABLE_KINDS,
  contentTypesHref,
  contentTypeTree,
  countIn,
  folderInHref,
  kindOfType,
  typeHref,
} from './type-tree-model.js'
import { changeKind, kindChoices } from './types-client.js'
import { CromboloTypesTreeElement } from './types-tree.js'

export default class CromboloTypeTreeElement extends CromboloTypesTreeElement {
  static properties = {
    _kindChangeable: { state: true },
    _changing: { state: true },
  }

  entity = 'document-type'
  noun = 'content type'

  listed({ kinds, kindChangeable }) {
    this._kindChangeable = kindChangeable
    return contentTypeTree(kinds)
  }

  /** Opens the rows down to what the address names: a folder's list, or an open type. */
  openToAddress() {
    const listed = folderInHref(location.pathname)
    if (listed === undefined) super.openToAddress()
    else if (this._listed) this.openTo(listed.split('/').slice(0, -1).join('/'))
  }

  make(folder) {
    askNewContentType(this, folder)
  }

  hrefOf(item) {
    return typeHref(item.key)
  }

  lookOf({ kind }) {
    return { icon: kindOfType(kind).icon, kind }
  }

  folderHref(path) {
    return url(contentTypesHref(path))
  }

  /** Story 510: a type kept in a file may become another kind. */
  moreChoices(item) {
    if (!this._kindChangeable || !item.movable || item.kind === 'formTypes') return []
    return CHANGEABLE_KINDS.filter((kind) => kind.kind !== item.kind).map((kind) => ({
      label: `Make ${kind.word === 'Composition' ? 'a composition' : `a ${kind.word.toLowerCase()}`}`,
      icon: kind.icon,
      run: () => this.#askKind(item, kind.kind),
    }))
  }

  /** What becoming `to` takes, asked before anything changes. */
  async #askKind(item, to) {
    this._problem = undefined
    const asked = await kindChoices(item.key)
    const choice = asked?.choices.find((c) => c.kind === to)
    if (!choice) {
      this._problem = 'That could not be done.'
      return
    }
    this._changing = {
      item,
      to,
      usedBy: choice.usedBy,
      loses: choice.loses,
      template: to === 'compositions' && asked.template,
    }
  }

  #changeKind(event) {
    event.preventDefault()
    const { item, to, template } = this._changing
    const kept = template ? new FormData(event.target).get('template')?.toString() : undefined
    this._changing = undefined
    this.send(() => changeKind(item.key, to, kept))
  }

  #changingKind() {
    const changing = this._changing
    if (!changing) return nothing
    const word = kindOfType(changing.to).word.toLowerCase()
    const close = {
      kind: 'secondary',
      label: changing.usedBy.length > 0 ? 'Close' : 'Cancel',
      onClick: () => {
        this._changing = undefined
      },
    }
    if (changing.usedBy.length > 0)
      return html`<div class="ask" role="alert">
        <p>${changing.item.name} can't be a ${word} while it is used:</p>
        <ul>
          ${changing.usedBy.map((use) => html`<li>${use}</li>`)}
        </ul>
        ${actionButtons(close)}
      </div>`
    return html`<form class="ask" @submit=${(event) => this.#changeKind(event)}>
      <p>Make ${changing.item.name} a ${word}?</p>
      ${
        changing.loses.length > 0
          ? html`<p>It loses:</p>
              <ul>
                ${changing.loses.map((setting) => html`<li>${setting}</li>`)}
              </ul>`
          : nothing
      }
      ${
        changing.template
          ? html`<label
                ><input type="radio" name="template" value="keep" checked /> Keep its template
                as shared code</label
              >
              <label><input type="radio" name="template" value="delete" /> Delete its template</label>`
          : nothing
      }
      ${actionButtons(close, {
        kind: 'primary',
        label: 'Change',
        onClick: (event) => event.currentTarget.closest('form')?.requestSubmit(),
      })}
    </form>`
  }

  render() {
    if (!this._listed) return html`<uui-loader></uui-loader>`
    const { tree } = this._listed
    const root = { label: 'Content types', icon: 'icon-item-arrangement', count: countIn(tree) }
    return this.drawn(() => this.drawFolder(tree, root), { above: this.#changingKind() })
  }

  static styles = [
    super.styles,
    css`
      .ask p,
      .ask ul,
      .ask label {
        flex: 1 1 100%;
        margin: 0;
      }
      .ask ul {
        padding-left: var(--uui-size-space-5);
      }
    `,
  ]
}

customElements.define('crombolo-type-tree', CromboloTypeTreeElement)
