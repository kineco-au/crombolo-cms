/**
 * The page's own editor as Page tools shows it (story 582): the workspace, fields and buttons
 * Umbraco gives the page, without its header and views, and its blocks opened in the same place.
 */
import { UmbExtensionsApiInitializer } from '@umbraco-cms/backoffice/extension-api'
import { umbExtensionsRegistry } from '@umbraco-cms/backoffice/extension-registry'
import { css, html, nothing, repeat } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import {
  UMB_DISCARD_CHANGES_MODAL,
  UMB_MODAL_MANAGER_CONTEXT,
  UmbModalManagerContext,
  umbOpenModal,
} from '@umbraco-cms/backoffice/modal'
import { UmbVariantId } from '@umbraco-cms/backoffice/variant'
import {
  UMB_VARIANT_WORKSPACE_CONTEXT,
  UmbWorkspaceSplitViewContext,
} from '@umbraco-cms/backoffice/workspace'
import { editIsOffered } from './main-read-only.js'
import { opening } from './page-editor-opening.js'
import { panelOf } from './page-editor-told.js'
import { inAWorkspace } from './workspace-client.js'
import { WORKSPACE_CHOSEN } from './workspace-contract.js'

/** Opens a block among the page's own fields, and everything else as the back office does. */
class BlocksInPlace extends UmbModalManagerContext {
  #others

  constructor(host, others) {
    super(host)
    this.#others = others
  }

  open(host, alias, args = {}) {
    const here = args.data?.entityType === 'block' && !location.pathname.includes('/create/')
    if (!here) return this.#others().open(host, alias, args)
    return super.open(host, 'Crombolo.Modal.PageEditorBlock', {
      ...args,
      modal: { ...args.modal, type: 'custom', element: () => import('./page-editor-layer.js') },
    })
  }
}

class CromboloPageEditorFormElement extends UmbLitElement {
  static properties = { _blocks: { state: true }, _bare: { state: true } }

  #modals
  #shown = []

  constructor() {
    super()
    this._blocks = []
    new UmbWorkspaceSplitViewContext(this).setSplitViewIndex(0)
    let others
    this.consumeContext(UMB_MODAL_MANAGER_CONTEXT, (manager) => {
      others = manager
    }).skipHost()
    this.#modals = new BlocksInPlace(this, () => others)
    const opened = new WeakSet()
    this.observe(this.#modals.modals, (modals) => {
      this.#shown = modals
      // One opened again takes the place of the one before it.
      if (this._blocks.some(({ modal }) => !modals.includes(modal)))
        this._blocks = this._blocks.filter(({ modal }) => modals.includes(modal))
      for (const modal of modals)
        if (!opened.has(modal)) {
          opened.add(modal)
          void this.#open(modal)
        }
    })
  }

  render() {
    return html`<div class="fields" ?inert=${this._blocks.length > 0}>
        <umb-workspace-editor .hideNavigation=${true} .enforceNoFooter=${true}></umb-workspace-editor>
      </div>
      ${repeat(
        this._blocks,
        ({ layer }) => layer,
        ({ layer }) => layer,
      )}
      <footer ?hidden=${this._bare}>
        <umb-extension-with-api-slot
          type="workspaceAction"
          .apiArgs=${(manifest) => [{ meta: manifest.meta }]}
        ></umb-extension-with-api-slot>
      </footer>`
  }

  #told = () => {
    // Read only in Main, the bar holds Edit in workspace (story 1114).
    this._bare = opening.state.readOnly === true && (inAWorkspace() || !editIsOffered())
  }

  connectedCallback() {
    super.connectedCallback()
    opening.addEventListener('change', this.#told)
    this.#told()
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    opening.removeEventListener('change', this.#told)
  }

  async #open(modal) {
    const { key } = modal
    const layer = document.createElement('umb-modal')
    const gone = () => {
      if (this.isConnected && this.#shown.includes(modal)) this.#modals.remove(key)
      this._blocks = this._blocks.filter((one) => one.layer !== layer)
    }
    modal.onSubmit().then(gone, gone)
    // Drawn once, so with what holds the block's fields already made.
    await layer.init(modal)
    if (!modal.isResolved() && this.#shown.includes(modal))
      this._blocks = [...this._blocks, { key, modal, layer }]
  }

  static styles = css`
    :host {
      position: relative;
      display: flex;
      flex-direction: column;
      height: 100%;
    }
    .fields {
      flex: 1;
      min-height: 0;
    }
    .fields[inert] {
      visibility: hidden;
    }
    umb-modal {
      position: absolute;
      inset: 0 0 var(--umb-footer-layout-height) 0;
      background: var(--uui-color-background);
    }
    footer {
      flex: none;
      display: flex;
      justify-content: flex-end;
      align-items: center;
      box-sizing: border-box;
      height: var(--umb-footer-layout-height);
      padding: 0 var(--uui-size-layout-1);
      border-top: 1px solid var(--uui-color-border);
      background: var(--uui-color-surface);
      white-space: nowrap;
    }
    footer[hidden] {
      display: none;
    }
    umb-modal:has(~ footer[hidden]) {
      bottom: 0;
    }
    umb-extension-with-api-slot {
      display: flex;
      gap: var(--uui-size-space-2);
    }
  `
}
customElements.define('crombolo-page-editor-form', CromboloPageEditorFormElement)

/** The languages of the page: the one asked for, or else the first there is. */
class CromboloPageEditorVariantsElement extends UmbLitElement {
  static properties = { _routes: { state: true } }

  #workspace
  #form = document.createElement('crombolo-page-editor-form')

  constructor() {
    super()
    this.consumeContext(UMB_VARIANT_WORKSPACE_CONTEXT, (workspace) => {
      this.#workspace = workspace
      this.observe(workspace?.variantOptions, (variants) => {
        this.#variants = variants ?? []
        this._routes = variants?.length ? this.#routesOf() : undefined
        opening.told()
      })
      if (workspace) opening.opened(0, this.#level(workspace))
    })
  }

  #level(workspace) {
    let loaded = false
    let changed = false
    const watch = () => {
      const now = workspace.getHasUnpersistedChanges()
      if (now === changed) return
      changed = now
      opening.told()
    }
    this.observe(workspace.persistedData, () => queueMicrotask(watch), 'saved')
    this.observe(workspace.data, () => queueMicrotask(watch), 'typed')
    this.observe(workspace.structure.contentTypeLoaded, (is) => {
      loaded = is
    })
    return {
      state: () => ({
        unique: workspace.getUnique(),
        type: workspace.getEntityType(),
        name: this.#variant(opening.culture)?.variant?.name,
        changed,
        readOnly:
          this.#variants.length > 0 &&
          workspace.readOnlyGuard.getIsPermittedForVariant(
            UmbVariantId.Create(this.#variant(opening.culture)),
          ),
      }),
      at: () => workspace.splitView.getWorkspaceRoute(),
      types: () =>
        loaded && workspace.getValues() ? workspace.structure.getContentTypes() : undefined,
      value: (alias) => {
        const values = workspace.getValues().filter((one) => one.alias === alias)
        return (values.find((one) => one.culture === opening.culture) ?? values[0])?.value
      },
      isFor: ({ unique }) => workspace.getUnique() === unique && this.#variants.length > 0,
      variant: (culture) => this.#variant(culture).unique,
    }
  }

  #variants = []

  #variant(culture) {
    return (
      this.#variants.find((one) => one.culture === culture && !one.segment) ??
      this.#variants.find((one) => !one.culture) ??
      this.#variants[0]
    )
  }

  #routesOf() {
    return [
      {
        path: ':variantPath',
        component: this.#form,
        setup: (_component, info) =>
          this.#workspace?.splitView.setVariantParts(info.match.fragments.consumed),
      },
      {
        path: '',
        pathMatch: 'full',
        resolve: () => {
          const variant = this.#variant(opening.culture)
          history.replaceState({}, '', `${location.pathname.replace(/\/$/, '')}/${variant.unique}`)
        },
      },
    ]
  }

  render() {
    if (!this._routes) return html`<umb-view-loader></umb-view-loader>`
    return html`<umb-router-slot
      .routes=${this._routes}
      @init=${(event) => this.#workspace?.splitView.setWorkspaceRoute(event.target.absoluteRouterPath)}
    ></umb-router-slot>`
  }

  static styles = css`
    :host {
      display: block;
      height: 100%;
    }
  `
}
customElements.define('crombolo-page-editor-variants', CromboloPageEditorVariantsElement)

/** One item's workspace, as `umb-workspace` makes it, drawn as the panel shows it. */
class CromboloPageEditorItemElement extends UmbLitElement {
  static properties = { entityType: { attribute: false }, _routes: { state: true } }

  willUpdate(changed) {
    if (!changed.has('entityType') || !this.entityType) return
    const { entityType } = this
    new UmbExtensionsApiInitializer(
      this,
      umbExtensionsRegistry,
      'workspace',
      (manifest) => [{ manifest }],
      (manifest) => manifest.meta.entityType === entityType,
      ([controller]) => this.#made(controller?.api),
      'pageEditorWorkspace',
    )
  }

  #made(api) {
    if (!api) return
    const contexts = new UmbExtensionsApiInitializer(
      api,
      umbExtensionsRegistry,
      'workspaceContext',
      [api],
    )
    api.initHook?.add(() =>
      Promise.race([
        contexts.asSettledPromise(),
        new Promise((resolve) => setTimeout(resolve, 2000)),
      ]),
    )
    this.observe(api.routes.routes, (routes) => {
      this._routes = routes
        .filter((route) => route.path.startsWith('edit/'))
        .map((route) => ({ ...route, component: CromboloPageEditorVariantsElement }))
    })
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
customElements.define('crombolo-page-editor-item', CromboloPageEditorItemElement)

export default class CromboloPageEditorElement extends UmbLitElement {
  #panel

  /** Put in another workspace from here, as *Open it there* does: the preview goes there too. */
  #moved = ({ detail: { key, name } }) => this.#panel.tell('moved', { workspace: { key, name } })

  connectedCallback() {
    super.connectedCallback()
    this.#panel = panelOf({
      show: (target) => void opening.show(target),
      leave: async () => this.#panel.tell('left', { may: await this.#mayLeave() }),
    })
    opening.addEventListener('change', this.#tell)
    window.addEventListener(WORKSPACE_CHOSEN, this.#moved)
    this.#panel.tell('ready')
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    opening.removeEventListener('change', this.#tell)
    window.removeEventListener(WORKSPACE_CHOSEN, this.#moved)
    this.#panel?.stop()
  }

  /** Umbraco's own question about unsaved changes. */
  async #mayLeave() {
    try {
      await umbOpenModal(this, UMB_DISCARD_CHANGES_MODAL)
      return true
    } catch {
      return false
    }
  }

  #tell = () => this.#panel?.tell('open', opening.state)

  #routes = [
    {
      path: ':entityType',
      component: CromboloPageEditorItemElement,
      setup: (component, info) => {
        component.entityType = info.match.params.entityType
      },
    },
  ]

  render() {
    return html`<umb-router-slot .routes=${this.#routes}></umb-router-slot>`
  }

  static styles = css`
    :host {
      position: fixed;
      inset: 0;
      visibility: visible;
      background: var(--uui-color-background);
    }
  `
}
customElements.define('crombolo-page-editor', CromboloPageEditorElement)
