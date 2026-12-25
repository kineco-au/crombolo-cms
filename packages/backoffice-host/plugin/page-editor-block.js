/**
 * A block's own fields in Page tools (story 582), in place of the page's: what is typed goes into
 * the page as it is typed, so the page's own *Save* saves it.
 */
import { UMB_BLOCK_WORKSPACE_ALIAS } from '@umbraco-cms/backoffice/block'
import {
  UmbExtensionApiInitializer,
  UmbExtensionsApiInitializer,
} from '@umbraco-cms/backoffice/extension-api'
import { umbExtensionsRegistry } from '@umbraco-cms/backoffice/extension-registry'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { opening } from './page-editor-opening.js'

/** The alias of the field that holds a block, from the block's address: after the language in the page's own. */
const aliasIn = (at) => {
  const parts = at.split('/modal/umb-modal-workspace/')
  return decodeURIComponent(parts.at(-1).split('/')[parts.length === 2 ? 1 : 0])
}

class CromboloPageEditorBlockFormElement extends UmbLitElement {
  render() {
    return html`<umb-workspace-editor .enforceNoFooter=${true}></umb-workspace-editor>`
  }

  static styles = css`
    :host {
      display: block;
      height: 100%;
    }
  `
}
customElements.define('crombolo-page-editor-block-form', CromboloPageEditorBlockFormElement)

export default class CromboloPageEditorBlockElement extends UmbLitElement {
  static properties = {
    data: { attribute: false },
    modalContext: { attribute: false },
    manifest: { attribute: false },
    _routes: { state: true },
  }

  #making

  /** Made once it is drawn, and gone with it: one left over would go on listening to the address. */
  connectedCallback() {
    super.connectedCallback()
    this.#making ??= new UmbExtensionApiInitializer(
      this,
      umbExtensionsRegistry,
      UMB_BLOCK_WORKSPACE_ALIAS,
      (manifest) => [{ manifest }],
      (permitted, controller) => {
        if (permitted && controller.api) this.#made(controller.api)
      },
    )
  }

  #made(api) {
    new UmbExtensionsApiInitializer(api, umbExtensionsRegistry, 'workspaceContext', [api])
    api.establishLiveSync()
    api.autoReportValidation()
    this.observe(api.routes.routes, (routes) => {
      this._routes = routes
        .filter((route) => route.path.startsWith('edit/'))
        .map((route) => ({
          ...route,
          component: CromboloPageEditorBlockFormElement,
          setup: (component, info) => {
            route.setup(component, info)
            this.#opened(api, info)
          },
        }))
    })
  }

  #level

  #opened(api, info) {
    const at = `${info.slot.constructAbsolutePath('')}/${info.match.fragments.consumed}`.replace(
      /([^:])\/\/+/g,
      '$1/',
    )
    let label
    this.observe(api.name, (name) => {
      label = name
      opening.told()
    })
    const loaded = {}
    for (const part of ['content', 'settings'])
      this.observe(
        api[part].structure.contentTypeLoaded,
        (is) => {
          loaded[part] = is
        },
        `loaded ${part}`,
      )
    if (this.#level) opening.closed(this.#level)
    this.#level = {
      within: aliasIn(at),
      key: decodeURIComponent(info.match.params.key),
      name: () => label?.replace(/^#\w+ /, ''),
      content: () => api.getData()?.contentKey,
      at: () => at,
      types: (settings) => {
        const part = settings ? 'settings' : 'content'
        return loaded[part] && api.getData() && api[part].getData()
          ? api[part].structure.getContentTypes()
          : undefined
      },
      value: (alias) => api.content.getData()?.values.find((one) => one.alias === alias)?.value,
    }
    opening.opened(at.split('/modal/umb-modal-workspace/').length - 1, this.#level)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    if (this.#level) opening.closed(this.#level)
    this.#level = undefined
    this.#making?.destroy()
    this.#making = undefined
  }

  render() {
    return this._routes
      ? html`<umb-router-slot .routes=${this._routes}></umb-router-slot>`
      : nothing
  }

  static styles = css`
    :host {
      display: block;
      height: 100%;
    }
  `
}
customElements.define('crombolo-page-editor-block', CromboloPageEditorBlockElement)
