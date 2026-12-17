/**
 * Search, a Settings tool: site search, its synonyms where what answers it takes them, and
 * the back office's search indexes, as tabs at addresses of their own under `dashboard/search/`. The indexes tab is Umbraco's own
 * screen, whose routes for one index sit below it.
 */
import { loadManifestElement } from '@umbraco-cms/backoffice/extension-api'
import { umbExtensionsRegistry } from '@umbraco-cms/backoffice/extension-registry'
import { css, html } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { settingsTabStyles, TAB_GAP } from './settings-tabs.js'
import { readSynonyms } from './synonyms-client.js'

/** Umbraco's search indexes screen, loaded as its own dashboard, which this tool overwrites, would be. */
async function indexesScreen() {
  const manifest = umbExtensionsRegistry.getByAlias('Umb.Dashboard.ExamineManagement')
  return { default: await loadManifestElement(manifest.element) }
}

/** The tabs, in order: each one's segment, its label, and its view. */
export const SEARCH_TABS = [
  {
    path: 'site-search',
    label: 'Site search',
    load: () => import('./site-searches-settings.js'),
  },
  {
    path: 'synonyms',
    label: 'Synonyms',
    load: () => import('./synonyms-view.js'),
    /** Whether it is shown on this site; a tab without one always is. */
    shown: () => readSynonyms().then(({ takes }) => takes),
  },
  { path: 'indexes', label: 'Search indexes', load: indexesScreen },
]

/** Where the tool is, relative to the back office. */
export const SEARCH_PATH = 'section/settings/dashboard/search'

export default class CromboloSearchToolElement extends UmbLitElement {
  static properties = {
    _routerPath: { state: true },
    _active: { state: true },
    _tabs: { state: true },
  }

  constructor() {
    super()
    this._routerPath = SEARCH_PATH
    this._active = SEARCH_TABS[0].path
    this._tabs = SEARCH_TABS.filter((tab) => !tab.shown)
  }

  async connectedCallback() {
    super.connectedCallback()
    const shown = await Promise.all(
      SEARCH_TABS.map((tab) => tab.shown?.().catch(() => false) ?? true),
    )
    this._tabs = SEARCH_TABS.filter((_, i) => shown[i])
  }

  #routes = [
    ...SEARCH_TABS.map((tab) => ({ path: tab.path, component: tab.load })),
    { path: '', pathMatch: 'full', redirectTo: SEARCH_TABS[0].path },
  ]

  render() {
    return html`
      <uui-tab-group style=${TAB_GAP}>
        ${this._tabs.map(
          (tab) => html`<uui-tab
            label=${tab.label}
            href=${`${this._routerPath}/${tab.path}`}
            ?active=${this._active === tab.path}
          >${tab.label}</uui-tab>`,
        )}
      </uui-tab-group>
      <umb-router-slot
        .routes=${this.#routes}
        @init=${(event) => {
          this._routerPath = event.target.absoluteRouterPath
        }}
        @change=${(event) => {
          // Below the router's own path. An index's
          // own page sits below its tab, at indexes/index/<name>.
          const { absoluteActiveViewPath: active = '', absoluteRouterPath: at = '' } = event.target
          const [open] = active.slice(at.length).split('/').filter(Boolean)
          this._active = SEARCH_TABS.find((tab) => tab.path === open)?.path ?? SEARCH_TABS[0].path
        }}
      ></umb-router-slot>
    `
  }

  static styles = [
    settingsTabStyles,
    css`
      :host {
        display: flex;
        flex-direction: column;
        height: 100%;
      }
      umb-router-slot {
        display: block;
        flex: 1 1 auto;
        min-height: 0;
      }
    `,
  ]
}

customElements.define('crombolo-search-tool', CromboloSearchToolElement)
