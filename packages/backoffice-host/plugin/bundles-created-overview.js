/**
 * The list of bundles that have been defined, inside the Created view.
 *
 * Reads through `UmbPackageRepository` rather than this plugin's own endpoints:
 * the definitions are the Management API's nine `package` operations, which are
 * contract-fixed and bearer-authenticated, and the repository already carries
 * the client's token. The plugin's `/crombolo/api/bundles` routes are a
 * different thing — installed npm bundles, on the session cookie — and one of
 * them is used here too: every bundle downloads as an npm package, and the name
 * and version it is packed under are not part of Umbraco's definition.
 */

import { css, html, nothing, repeat } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { umbConfirmModal } from '@umbraco-cms/backoffice/modal'
import { UmbPackageRepository } from '@umbraco-cms/backoffice/package'
import {
  createdDownloadUrl,
  downloadSaid,
  readCreatedPackage,
  saveCreatedPackage,
} from './bundles-client.js'
import { downloadFile } from './download.js'

const TAKE = 10

/** Where the builder lives, which is Umbraco's route and not ours to rename. */
export const BUILDER_PATH = 'section/settings/dashboard/extensions/created/package-builder'

export default class CromboloBundlesCreatedOverviewElement extends UmbLitElement {
  static properties = {
    _items: { state: true },
    _loading: { state: true },
    _total: { state: true },
    _page: { state: true },
    _packages: { state: true },
    _editing: { state: true },
    _draft: { state: true },
    _downloading: { state: true },
    _withMedia: { state: true },
    _problem: { state: true },
    _said: { state: true },
  }

  #repository = new UmbPackageRepository(this)

  constructor() {
    super()
    this._items = []
    this._loading = true
    this._total = 0
    this._page = 1
    this._packages = {}
    this._editing = ''
    this._draft = { name: '', version: '' }
    this._problem = ''
    this._said = ''
  }

  connectedCallback() {
    super.connectedCallback()
    this.#load()
  }

  async #load() {
    this._loading = true
    const skip = this._page * TAKE - TAKE
    const data = await this.#repository.getCreatedPackages({ skip, take: TAKE })
    this._items = data?.items ?? []
    this._total = data?.total ?? 0
    this._loading = false
    const packages = {}
    await Promise.all(
      this._items
        .filter((item) => item.unique)
        .map(async (item) => {
          packages[item.unique] = await readCreatedPackage(item.unique).catch(() => undefined)
        }),
    )
    this._packages = packages
  }

  #edit(item) {
    const pkg = this._packages[item.unique]
    this._editing = item.unique
    this._problem = ''
    this._draft = {
      name: pkg?.set?.name ? pkg.name : '',
      version: pkg?.set?.version ? pkg.version : '',
      kind: pkg?.kind ?? 'extension',
    }
  }

  async #save() {
    const outcome = await saveCreatedPackage(this._editing, this._draft)
    if (!outcome.ok) {
      this._problem = outcome.message ?? 'Those details could not be saved.'
      return
    }
    this._packages = { ...this._packages, [this._editing]: outcome.package }
    this._editing = ''
  }

  #renderEditor(item) {
    if (this._editing !== item.unique) return nothing
    const pkg = this._packages[item.unique]
    return html`
      <div class="package-editor">
        <p>
          This bundle downloads as the npm package <code>${pkg?.name}@${pkg?.version}</code>.
          Leave a field empty to go back to the name taken from the bundle's own name, and
          version 1.0.0.
        </p>
        <uui-select
          label="What it is for"
          .options=${[
            {
              name: 'An extension, for other sites to install',
              value: 'extension',
              selected: this._draft.kind !== 'site',
            },
            {
              name: 'A site bundle, to move this site to another environment',
              value: 'site',
              selected: this._draft.kind === 'site',
            },
          ]}
          @change=${(event) => (this._draft = { ...this._draft, kind: event.target.value })}></uui-select>
        <p class="note">
          ${
            this._draft.kind === 'site'
              ? html`A site bundle carries its templates and partial views as the other site's own,
                  and is applied there with <code>crombolo site apply</code>. It is never installed.`
              : html`An extension's templates and partial views render in its own process on the
                  sites that install it, which grant it permission to.`
          }
        </p>
        <uui-input
          label="Name"
          placeholder=${pkg?.name ?? ''}
          .value=${this._draft.name}
          @input=${(event) => (this._draft = { ...this._draft, name: event.target.value })}></uui-input>
        <uui-input
          label="Version"
          placeholder="1.0.0"
          .value=${this._draft.version}
          @input=${(event) => (this._draft = { ...this._draft, version: event.target.value })}></uui-input>
        ${this._problem ? html`<p class="problem">${this._problem}</p>` : nothing}
        <uui-button look="primary" label="Save" @click=${() => this.#save()}></uui-button>
        <uui-button label="Cancel" @click=${() => (this._editing = '')}></uui-button>
      </div>
    `
  }

  #toggleDownload(item) {
    this._downloading = this._downloading === item.unique ? '' : item.unique
    this._withMedia = false
    this._problem = ''
    this._said = ''
  }

  /** The package, with its media files only when ticked: off by default (story 195). */
  async #download(item) {
    const query = this._withMedia ? '?withMedia=true' : ''
    const pkg = this._packages[item.unique]
    this._problem = ''
    try {
      const response = await downloadFile(
        createdDownloadUrl(item.unique, query),
        pkg ? `${pkg.name}-${pkg.version}.tgz` : 'bundle.tgz',
      )
      const counted = (name) => Number(response.headers.get(name) ?? 0)
      this._said = downloadSaid({
        drafts: counted('crombolo-drafts'),
        membersLeftOut: counted('crombolo-members-left-out'),
      })
      if (!this._said) this._downloading = ''
    } catch (error) {
      this._problem = error.message
    }
  }

  #renderDownload(item) {
    if (this._downloading !== item.unique) return nothing
    return html`
      <div class="package-editor">
        <uui-checkbox
          label="Include media files"
          .checked=${this._withMedia}
          @change=${(event) => (this._withMedia = event.target.checked)}></uui-checkbox>
        <p>
          Without them, installing the bundle brings its media items without their files.
        </p>
        ${this._problem ? html`<p class="problem" role="alert">${this._problem}</p>` : nothing}
        ${this._said ? html`<p role="status">${this._said}</p>` : nothing}
        <uui-button look="primary" label="Download" @click=${() => this.#download(item)}></uui-button>
        <uui-button label="Cancel" @click=${() => (this._downloading = '')}></uui-button>
      </div>
    `
  }

  #detail(item) {
    const pkg = this._packages[item.unique]
    return pkg ? `${pkg.name}@${pkg.version}${pkg.kind === 'site' ? ', a site bundle' : ''}` : ''
  }

  #onPageChange(event) {
    const current = event.target.current
    if (current === this._page) return
    this._page = current
    this.#load()
  }

  async #remove(item) {
    if (!item.unique) return
    await umbConfirmModal(this, {
      color: 'danger',
      headline: `Remove ${item.name}?`,
      content: 'Are you sure you want to delete this bundle?',
      confirmLabel: '#general_delete',
    })
    if (!(await this.#repository.deleteCreatedPackage(item.unique))) return
    this._items = this._items.filter((other) => other.unique !== item.unique)
    this._total = Math.max(0, this._total - 1)
  }

  #open(item) {
    if (!item.unique) return
    window.history.pushState({}, '', `${BUILDER_PATH}/edit/${item.unique}`)
  }

  #renderPagination() {
    const pages = Math.ceil(this._total / TAKE)
    if (pages <= 1) return nothing
    return html`
      <div id="pages">
        <uui-pagination
          .total=${pages}
          .current=${this._page}
          @change=${this.#onPageChange}></uui-pagination>
      </div>
    `
  }

  render() {
    // The button stays put while the list loads, as it does upstream: it is the
    // only way to reach the builder, and a loader that hides it makes the view
    // look empty on every page change.
    return html`
      <uui-button
        color="default"
        look="outline"
        href=${`${BUILDER_PATH}/create`}
        label="Create"></uui-button>
      ${
        this._loading
          ? html`<div id="loader"><uui-loader></uui-loader></div>`
          : this._items.length === 0
            ? html`<h2 id="empty">${this.localize.term('packager_noPackagesCreated')}</h2>`
            : html`
            <uui-box headline="Created bundles">
              <uui-table>
                <uui-table-head>
                  <uui-table-head-cell>Name</uui-table-head-cell>
                  <uui-table-head-cell>Downloads as</uui-table-head-cell>
                  <uui-table-head-cell></uui-table-head-cell>
                </uui-table-head>
                ${repeat(
                  this._items,
                  (item) => item.unique,
                  (item) => html`
                    <uui-table-row>
                      <uui-table-cell>${item.name}</uui-table-cell>
                      <uui-table-cell><code>${this.#detail(item)}</code></uui-table-cell>
                      <uui-table-cell class="buttons">
                        <uui-button look="secondary" label="Edit" @click=${() => this.#open(item)}></uui-button>
                        <uui-button
                          look="secondary"
                          label="Name and version"
                          @click=${() => this.#edit(item)}></uui-button>
                        <uui-button
                          look="secondary"
                          label="Download"
                          @click=${() => this.#toggleDownload(item)}></uui-button>
                        <uui-button
                          look="secondary"
                          color="danger"
                          label=${this.localize.term('general_delete')}
                          @click=${() => this.#remove(item)}></uui-button>
                      </uui-table-cell>
                    </uui-table-row>
                  `,
                )}
              </uui-table>
              ${this._items.map((item) => this.#renderEditor(item))}
              ${this._items.map((item) => this.#renderDownload(item))}
            </uui-box>
          `
      }
      ${this.#renderPagination()}
    `
  }

  static styles = css`
    :host {
      display: block;
      padding: var(--uui-size-layout-1);
    }
    uui-box {
      margin: var(--uui-size-space-5) 0;
      padding-bottom: var(--uui-size-space-1);
    }
    #loader,
    #pages {
      display: flex;
      justify-content: center;
    }
    #empty {
      text-align: center;
      opacity: 0.6;
    }
    .package-editor {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--uui-size-space-3);
      padding: var(--uui-size-space-4) var(--uui-size-space-5);
      background: var(--uui-color-surface-alt);
    }
    .package-editor p {
      flex-basis: 100%;
      margin: 0;
    }
    .problem {
      color: var(--uui-color-danger-standalone);
    }
    .note {
      color: var(--uui-color-text-alt);
    }
    .buttons {
      white-space: nowrap;
      text-align: right;
    }
  `
}

customElements.define('crombolo-bundles-created-overview', CromboloBundlesCreatedOverviewElement)
