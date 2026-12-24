/**
 * Settings, laid out as Crombolo's (story 234): a landing page of cards, each
 * tool on its own without a tab bar. Built from the pieces Umbraco's
 * `umb-section-default` uses, and drawn in its place through the
 * `Crombolo.SectionLayout.Settings` manifest. Structure and Code, places under
 * Content (story 385), are drawn by the same element, each with its tree beside
 * every page; Settings sends their old addresses there.
 */

import { UMB_CURRENT_USER_CONTEXT } from '@umbraco-cms/backoffice/current-user'
import {
  createExtensionApi,
  createExtensionElement,
  UmbExtensionsElementInitializer,
  UmbExtensionsManifestInitializer,
} from '@umbraco-cms/backoffice/extension-api'
import { umbExtensionsRegistry } from '@umbraco-cms/backoffice/extension-registry'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { UmbRouteNotFoundElement } from '@umbraco-cms/backoffice/router'
import { UmbTextStyles } from '@umbraco-cms/backoffice/style'
import { aliasToPath, pathFolderName } from '@umbraco-cms/backoffice/utils'
import { UmbViewController } from '@umbraco-cms/backoffice/view'
import {
  ADVANCED_MENU,
  advancedTool,
  advancedToolTitle,
  CARDS,
  CODE_MENU,
  crumbsFor,
  SIDEBAR_APPS,
  STRUCTURE_MENU,
  settingsCards,
  treeFor,
} from './settings-cards.js'
import './breadcrumb.js'
import './settings-title.js'
import { SPLIT_STYLES, savedPosition, savePosition } from './section-split.js'
import './settings-card.js'
import { liveSiteState } from './live-site.js'

const base = () =>
  (document.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(/\/$/, '')

/** The cards whose feature needs a secret that is not set, each with what to say (story 602). */
const attention = async () => {
  const response = await fetch(`${base()}/crombolo/api/settings-attention`, {
    credentials: 'include',
    headers: { accept: 'application/json' },
  })
  if (!response.ok) throw new Error(`settings-attention responded ${response.status}`)
  return new Map((await response.json()).items.map((item) => [item.card, item.reason]))
}

const menuOf = (manifest, menu) => manifest.meta?.menus?.includes(menu) === true

/** Which place a section is (story 385): Structure or Code, with a tree; anything else is Settings. */
const MODES = {
  'Crombolo.Section.Types': 'structure',
  'Crombolo.Section.Code': 'code',
}

/** Where each place is now. */
const PLACE_PATHS = { structure: 'section/content/structure', code: 'section/content/code' }

/** The Workflows card (story 674), where workflows were a node of Components before. */
const WORKFLOWS_CARD = 'section/settings/dashboard/workflows'

/** Sends an address to another, as a bookmark of one that moved should. */
const moveTo = (path) => {
  history.replaceState(null, '', `${new URL(path, document.baseURI).pathname}${location.search}`)
}

export class CromboloSettingsSectionElement extends UmbLitElement {
  static properties = {
    _routes: { state: true },
    _sidebarApps: { state: true },
    _tree: { state: true },
    _crumbs: { state: true },
    _tool: { state: true },
  }

  #dashboards = []
  #menuItems = []
  #sectionRoutes = []
  #landing
  /** Whether this user holds Users, whose card is here (story 429). */
  #users = false
  #viewContexts = new Map()
  #providedView
  #manifest

  get manifest() {
    return this.#manifest
  }

  /** Set as the section is opened; the place it is decides the routes. */
  set manifest(value) {
    this.#manifest = value
    this.#createRoutes()
    this.#leaveCode()
  }

  /** Whether this user holds Components, where Code's files are now (story 524). */
  #components = false

  /**
   * Code's addresses open the same file under Components (story 524). Someone with Code
   * and not Components stays: Code is their Components.
   */
  #leaveCode() {
    if (this.#mode() !== 'code' || !this.#components) return
    const at = location.pathname.indexOf(`/${PLACE_PATHS.code}`)
    if (at === -1) return
    const rest = location.pathname.slice(at + PLACE_PATHS.code.length + 1)
    moveTo(`${PLACE_PATHS.structure}${rest}`)
  }

  #mode() {
    return MODES[this.#manifest?.alias] ?? 'settings'
  }

  constructor() {
    super()
    this.consumeContext(UMB_CURRENT_USER_CONTEXT, (user) => {
      this.observe(user?.currentUser, (current) => {
        this.#users = current?.allowedSections?.includes('Umb.Section.Users') ?? false
        this.#components = current?.allowedSections?.includes('Crombolo.Section.Types') ?? false
        this.#refreshLanding()
        this.#leaveCode()
      })
    })
    new UmbExtensionsElementInitializer(
      this,
      umbExtensionsRegistry,
      'sectionSidebarApp',
      null,
      (apps) => {
        // Marked as Umbraco's section marks them, which tests and tours find them by.
        for (const app of apps)
          app.component?.setAttribute('data-mark', `section-sidebar:${app.manifest.alias}`)
        this._sidebarApps = apps.filter((a) => Object.values(SIDEBAR_APPS).includes(a.alias))
      },
    )
    new UmbExtensionsManifestInitializer(
      this,
      umbExtensionsRegistry,
      'dashboard',
      null,
      (dashboards) => {
        this.#dashboards = dashboards.map((d) => d.manifest)
        this.#createRoutes()
      },
    )
    new UmbExtensionsManifestInitializer(
      this,
      umbExtensionsRegistry,
      'menuItem',
      (m) => menuOf(m, STRUCTURE_MENU) || menuOf(m, CODE_MENU) || menuOf(m, ADVANCED_MENU),
      (items) => {
        this.#menuItems = items.map((i) => i.manifest)
        this.#refreshLanding()
      },
    )
    new UmbExtensionsManifestInitializer(
      this,
      umbExtensionsRegistry,
      'sectionRoute',
      null,
      async (extensions) => {
        this.#sectionRoutes = await Promise.all(
          extensions
            .filter((extension) => extension.manifest.element)
            .map(async (extension) => {
              const api = await createExtensionApi(this, extension.manifest)
              if (api) api.manifest = extension.manifest
              return {
                path:
                  api?.getPath?.() ||
                  extension.manifest.meta?.path ||
                  aliasToPath(extension.manifest.alias),
                component: () => createExtensionElement(extension.manifest),
                setup: (element, info) => {
                  const entityType = info?.match?.params?.entityType
                  const tree = treeFor(entityType)
                  // A Structure or Code editor at its Settings address opens in its place.
                  if (tree && this.#mode() === 'settings') {
                    moveTo(
                      location.pathname.replace(/\/section\/settings\//, `/${PLACE_PATHS[tree]}/`),
                    )
                    return
                  }
                  // A member type's editor is in Members (story 633), or Settings with a live site.
                  const place = liveSiteState.get() ? 'settings' : 'member-management'
                  if (
                    entityType?.startsWith('member-type') &&
                    (place !== 'settings' || this.#mode() !== 'settings')
                  ) {
                    moveTo(
                      location.pathname.replace(
                        /\/section\/(settings|content\/structure)\//,
                        `/section/${place}/`,
                      ),
                    )
                    return
                  }
                  api?.setup?.(element, info)
                  this.#showing(tree, {
                    title: tree ? undefined : advancedToolTitle(this.#advanced(), entityType),
                    tool: tree ? undefined : advancedTool(this.#advanced(), entityType),
                  })
                },
              }
            }),
        )
        this.#createRoutes()
      },
    )
  }

  #label(manifest) {
    const label = manifest.meta?.label ?? manifest.name ?? manifest.alias
    return this.localize.string(label)
  }

  #description(manifest) {
    const text = manifest.meta?.description
    return text ? this.localize.string(text) : undefined
  }

  #dashboardPath(manifest) {
    return `dashboard/${manifest.meta?.pathname || pathFolderName(manifest.meta?.label ?? manifest.name ?? manifest.alias)}`
  }

  #cards() {
    return settingsCards({
      dashboards: this.#dashboards.map((d) => ({
        alias: d.alias,
        label: this.#label(d),
        description: this.#description(d),
        bundle: d.cromboloBundle,
        path: this.#dashboardPath(d),
      })),
      advanced: this.#advanced(),
      users: this.#users,
    })
  }

  #refreshLanding() {
    if (this.#landing) this.#landing.groups = this.#cards()
  }

  /** Which tree shows, the trail that heads the page, and a tool's title section. */
  #showing(tree, { title, tool } = {}) {
    const mode = this.#mode()
    // Structure and Code keep their tree beside every page; Settings has none.
    this._tree = mode === 'settings' ? undefined : mode
    tree = this._tree
    this._crumbs = crumbsFor({ tree, title })
    this._tool = tool
  }

  #advanced() {
    return this.#menuItems
      .filter((m) => menuOf(m, ADVANCED_MENU))
      .map((m) => ({
        alias: m.alias,
        label: this.#label(m),
        description: this.#description(m),
        bundle: m.cromboloBundle,
        entityType: m.meta?.entityType,
      }))
  }

  #viewContext(manifest) {
    let context = this.#viewContexts.get(manifest.alias)
    // A view's controller is destroyed with the section it was made in: make another.
    if (!context || typeof context.provideAt !== 'function') {
      context = new UmbViewController(this, manifest.alias)
      context.inherit()
      this.#viewContexts.set(manifest.alias, context)
    }
    context.setTitle(this.#label(manifest))
    return context
  }

  #createRoutes() {
    const landing = {
      component: () => document.createElement('crombolo-settings-landing'),
      setup: (element) => {
        this.#landing = element
        this.#refreshLanding()
        this.#showing(undefined)
      },
    }
    const tree = (name) => ({
      path: name,
      component: () => document.createElement('crombolo-settings-tree-start'),
      setup: (element) => {
        element.tree = name
        this.#showing(name)
      },
    })
    const dashboards = this.#dashboards.map((manifest) => ({
      path: this.#dashboardPath(manifest),
      component: () => createExtensionElement(manifest),
      setup: (component) => {
        const context = this.#viewContext(manifest)
        if (this.#providedView !== context) this.#providedView?.unprovide()
        if (component) {
          this.#providedView = context
          context.provideAt(component)
          component.manifest = manifest
        }
        this.#showing(undefined, {
          title: this.#label(manifest),
          // The landing card's words for it, where there are any.
          tool: {
            alias: manifest.alias,
            heading: CARDS[manifest.alias]?.title ?? this.#label(manifest),
            description: CARDS[manifest.alias]?.description ?? this.#description(manifest),
          },
        })
      },
    }))
    // Content types' list and Forms are in Components' tree, which stays beside them.
    const forms = (path, tag, load) => ({
      path,
      component: async () => {
        await load()
        return document.createElement(tag)
      },
      setup: () => this.#showing('structure'),
    })
    const moved = (path, to) => ({
      path,
      component: () => document.createElement('div'),
      setup: () => moveTo(to),
    })
    const mode = this.#mode()
    if (mode !== 'settings') {
      this._routes = [
        ...(mode === 'structure'
          ? [
              forms('content-types', 'crombolo-type-list', () => import('./type-list.js')),
              forms('forms', 'crombolo-forms-overview', () => import('./forms-overview.js')),
              // Story 674: workflows are a Settings card now; their old address leads there.
              moved('workflows', WORKFLOWS_CARD),
              // Stories 645 and 713: the action modules, and one opened from the Actions row.
              forms('actions', 'crombolo-actions-overview', () => import('./actions-overview.js')),
              // Story 767: every address the site answers, and a route module.
              forms('routes', 'crombolo-routes-overview', () => import('./routes-overview.js')),
              // Story 770: everything that runs around the site's pages, and a module of it.
              forms(
                'middleware',
                'crombolo-middleware-overview',
                () => import('./middleware-overview.js'),
              ),
            ]
          : []),
        ...this.#sectionRoutes,
        { ...tree(mode), path: '', pathMatch: 'full' },
        { path: '**', component: UmbRouteNotFoundElement },
      ]
      return
    }
    // Structure and Code were Settings' trees, and Forms a node in Structure: the
    // addresses people have open them in their places (story 385).
    this._routes = [
      moved('forms/entries', 'section/inbox/view/entries'),
      moved('forms', `${PLACE_PATHS.structure}/forms`),
      moved('workflows', WORKFLOWS_CARD),
      moved('structure', PLACE_PATHS.structure),
      moved('code', PLACE_PATHS.code),
      // Umbraco's welcome, which this page replaces: an address people have.
      { path: 'dashboard/welcome', ...landing },
      // Bundles became Extensions: its old addresses, tab and all, go to the new ones.
      {
        path: 'dashboard/bundles',
        component: () => {
          window.location.replace(
            window.location.href.replace('/dashboard/bundles', '/dashboard/extensions'),
          )
          return document.createElement('div')
        },
      },
      ...dashboards,
      // Last, so that it is the screen's own address where a live site is named.
      moved('dashboard/member-types', 'section/member-management'),
      ...this.#sectionRoutes,
      { path: '', pathMatch: 'full', ...landing },
      { path: '**', component: UmbRouteNotFoundElement },
    ]
    // The router keeps a page it already shows, so the cards need telling.
    this.#refreshLanding()
  }

  #sectionPath() {
    return `section/${this.manifest?.meta?.pathname ?? 'settings'}`
  }

  render() {
    const shown = this._tree ? SIDEBAR_APPS[this._tree] : undefined
    const section = this.#sectionPath()
    const crumbs = (this._crumbs ?? []).map((c) => ({
      label: c.label,
      href: c.home
        ? document.baseURI
        : c.path === undefined
          ? undefined
          : c.path
            ? `${section}/${c.path}`
            : section,
    }))
    const main = html`<umb-section-main slot="end">
      ${
        crumbs.length > 0
          ? html`<crombolo-breadcrumb class="crumbs" .items=${crumbs}></crombolo-breadcrumb>`
          : nothing
      }
      ${
        this._tool
          ? html`<crombolo-settings-title
              heading=${this._tool.heading}
              description=${this._tool.description ?? ''}></crombolo-settings-title>`
          : nothing
      }
      ${this._routes ? html`<umb-router-slot data-tool=${this._tool?.alias ?? ''} .routes=${this._routes}></umb-router-slot>` : nothing}
    </umb-section-main>`
    // Both trees stay in the page, the one not in use hidden, as Umbraco's own
    // Settings keeps its menus. A tree taken out and put back breaks: the trees
    // share the section's expansion state, and a detached one still answers it.
    // Out of the split's start slot, the sidebar stays in the page but takes no room.
    return html`<umb-split-panel
      lock="start"
      snap="300px"
      .position=${savedPosition() ?? 'var(--umb-split-panel-initial-position)'}
      @position-changed=${savePosition}
    ><umb-section-sidebar slot=${shown ? 'start' : 'none'} ?hidden=${!shown}>
        ${(this._sidebarApps ?? []).map(
          (app) => html`<div class="tree" ?hidden=${app.alias !== shown}>${app.component}</div>`,
        )}
      </umb-section-sidebar>
      ${main}</umb-split-panel>`
  }

  static styles = [
    UmbTextStyles,
    SPLIT_STYLES,
    css`
      /*
       * Service status: an Info count, which Umbraco draws in the default colour (the
       * theme's terracotta), in neutral grey, so only real warnings look like them.
       */
      umb-router-slot[data-tool='Umb.Dashboard.HealthCheck'] {
        --uui-color-default: var(--uui-color-text-alt, #515054);
        --uui-color-default-emphasis: var(--uui-color-text, #1b1b1b);
        --uui-color-default-standalone: var(--uui-color-text-alt, #515054);
        --uui-color-default-contrast: var(--uui-color-surface, #fff);
      }
      :host {
        flex: 1 1 auto;
        height: 100%;
        display: flex;
      }
      umb-section-sidebar[hidden],
      .tree[hidden] {
        display: none;
      }
      umb-section-main {
        flex: 1 1 auto;
      }
      /* Umbraco's own views scroll inside their layout; the landing page and a
         tree's start page have none, so the area under the trail scrolls them. */
      umb-router-slot {
        display: block;
        flex: 1 1 auto;
        min-height: 0;
        overflow-y: auto;
      }
      /* Small capitals above the title, on the page as the title is. */
      .crumbs {
        display: block;
        padding: var(--uui-size-space-6) var(--uui-size-layout-1) var(--uui-size-space-2);
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--uui-color-text-alt);
      }
      /* Umbraco's workspace headers, Webhooks' among them, as short as the tools' titles. */
      umb-section-main {
        --umb-header-layout-height: 56px;
      }
    `,
  ]
}

/** The landing page: a box of cards per group, each marked while it needs a secret it lacks. */
export class CromboloSettingsLandingElement extends UmbLitElement {
  static properties = { groups: { attribute: false }, _attention: { state: true } }

  connectedCallback() {
    super.connectedCallback()
    // An explanation, not a control: a failure leaves it out.
    attention().then(
      (found) => {
        this._attention = found
      },
      () => {},
    )
  }

  render() {
    return html`
      ${(this.groups ?? []).map(
        ({ group, bundle, cards }) => html`<section>
          <h2>
            ${group}
            ${
              bundle
                ? html`<a class="tag" href=${bundle.path} title=${`The ${bundle.name} bundle, which adds these`}
                    >Bundle: ${bundle.packageName}</a
                  >`
                : nothing
            }
          </h2>
          <div class="cards">
            ${cards.map(
              (card) =>
                html`<crombolo-settings-card
                  href=${`section/settings/${card.path}`}
                  heading=${card.title}
                  description=${card.description ?? ''}
                  warning=${this._attention?.get(card.alias) ?? nothing}
                ></crombolo-settings-card>`,
            )}
          </div>
        </section>`,
      )}
    `
  }

  static styles = [
    UmbTextStyles,
    css`
      :host {
        display: block;
        padding: var(--uui-size-layout-1);
        max-width: 72rem;
      }
      section + section {
        margin-top: var(--uui-size-layout-2);
      }
      h2 {
        font-size: var(--uui-type-h5-size);
        font-weight: 800;
        letter-spacing: -0.01em;
        margin: 0 0 var(--uui-size-space-4);
      }
      h2 .tag {
        margin-left: var(--uui-size-space-2);
        padding: 0.1em 0.6em;
        border: 1px solid var(--uui-color-border-standalone);
        border-radius: 999px;
        color: var(--uui-color-text-alt);
        font-size: var(--uui-type-small-size);
        font-weight: 600;
        letter-spacing: 0;
        vertical-align: middle;
        text-decoration: none;
      }
      h2 a.tag:hover,
      h2 a.tag:focus-visible {
        border-color: var(--uui-color-interactive-emphasis);
        color: var(--uui-color-interactive-emphasis);
      }
      .cards {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr));
        gap: var(--uui-size-space-5);
      }
    `,
  ]
}

/** What Code shows until something in its tree is chosen; Components shows nothing (story 522). */
export class CromboloSettingsTreeStartElement extends UmbLitElement {
  static properties = { tree: { attribute: false } }

  render() {
    if (this.tree !== 'code') return nothing
    return html`<uui-box headline="Code"
      ><p>Choose a component, stylesheet or script in the tree to edit it.</p></uui-box
    >`
  }

  static styles = [
    UmbTextStyles,
    css`
      :host {
        display: block;
        padding: var(--uui-size-layout-1);
        max-width: 48rem;
      }
    `,
  ]
}

customElements.define('crombolo-settings-section', CromboloSettingsSectionElement)
customElements.define('crombolo-settings-landing', CromboloSettingsLandingElement)
customElements.define('crombolo-settings-tree-start', CromboloSettingsTreeStartElement)

export default CromboloSettingsSectionElement
