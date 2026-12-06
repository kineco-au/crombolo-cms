/**
 * Story 522: an open page type, block type or composition says its kind beside its name.
 * The back office's type header places this element; a media or member type has no
 * document-type workspace, so it shows nothing there.
 */
import { UMB_DOCUMENT_TYPE_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/document-type'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { kindByKey, kindOfNewTypeHref, kindOfType } from './type-tree-model.js'
import { listTypes } from './types-client.js'

export class CromboloTypeKindElement extends UmbLitElement {
  static properties = { _kind: { state: true } }

  #unique
  #isElement = false

  constructor() {
    super()
    this.consumeContext(UMB_DOCUMENT_TYPE_WORKSPACE_CONTEXT, (context) => {
      if (!context) return
      this.observe(context.isElement, (value) => {
        this.#isElement = Boolean(value)
        this.#settle()
      })
      this.observe(context.unique, (unique) => {
        this.#unique = unique
        this.#settle()
      })
    })
  }

  #listed
  async #settle() {
    if (!this.#unique) return
    this.#listed ??= listTypes().then(({ kinds }) => kinds)
    const unique = this.#unique
    const kind = kindByKey(await this.#listed, unique)
    if (unique !== this.#unique) return
    // Story 523: a new one, not yet saved, is the kind its address says.
    this._kind =
      kind ?? kindOfNewTypeHref(window.location.pathname) ?? (this.#isElement ? 'blocks' : 'pages')
  }

  render() {
    const kind = this._kind && kindOfType(this._kind)
    if (!kind) return nothing
    return html`<umb-icon name=${kind.icon}></umb-icon>${kind.word}`
  }

  static styles = css`
    :host {
      display: inline-flex;
      flex: none;
      align-items: center;
      gap: var(--uui-size-space-1);
      color: var(--uui-color-text-alt);
      font-size: var(--uui-type-small-size);
      white-space: nowrap;
    }
  `
}

if (!customElements.get('crombolo-type-kind'))
  customElements.define('crombolo-type-kind', CromboloTypeKindElement)

/** An entry point: loading the module defines the element, so there is nothing more to do. */
export const onInit = () => {}
