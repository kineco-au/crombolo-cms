/**
 * The workspace chosen in the list at Workspaces: what it is for, who sees it, who made
 * it and when, who it is shared with, and below, as tabs, what it changed and the temporary
 * records the person's own visits to its site made (story 734). Its owner renames it, says
 * what it is for and who sees it; it is entered, merged, shared and deleted from here.
 * Main, chosen there, says what Main is.
 */
import { UMB_CURRENT_USER_CONTEXT } from '@umbraco-cms/backoffice/current-user'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { changedActionRows } from './actions-model.js'
import { ask } from './ask.js'
import { PAGE_WORDS } from './change-page-model.js'
import { changesApi } from './changes-client.js'
import { CHANGE_TAGS } from './changes-list-model.js'
import { actionButtons } from './dialog-actions.js'
import { filterPillStyles } from './filter-pills.js'
import { middlewareSection } from './middleware-changes.js'
import { addToRelease, takeOut } from './release-parts.js'
import { releasesApi } from './releases-client.js'
import { RELEASES_SECTION } from './releases-count.js'
import { RELEASE_WORDS } from './releases-model.js'
import { releasesHref } from './releases-state.js'
import { routesSection, routesSectionStyles } from './route-changes.js'
import { changeApproved } from './workspace-approved.js'
import { switchWorkspace } from './workspace-choosing.js'
import {
  changeOf,
  colourOf,
  controlsFor,
  givenColour,
  heldCount,
  inkOn,
  mergeRows,
  PALETTE,
  PALETTE_NAMES,
  readAlone,
  whoSees,
  workspaceFacts,
  workspacesApi,
  workspacesOnly,
} from './workspace-client.js'
import {
  audienceEditor,
  deleteWorkspace,
  here,
  sharedFrom,
  workspaceTarget,
} from './workspace-switch.js'
import './callout.js'
import './workspace-request.js'
import { personOf } from './person.js'
import { LIVE_WORDS } from './workspace-bar-model.js'
import { goLiveTagged, stateTagged } from './workspace-go-live.js'
import { recordToggles, recordWords, shownRecords } from './workspace-records-model.js'
import {
  APPROVED_LABEL,
  CHANGE_LABEL,
  offersUndo,
  VIEW_REQUEST,
} from './workspace-request-model.js'
import './workspace-notifications.js'
import './workspace-scheduling.js'
import { keptAsk, readsAsk, withAsk } from './workspace-scheduling-model.js'
import { UNDO_LABEL, undoChange } from './workspace-undo.js'
import {
  atWorkspaces,
  changeAddress,
  chosenTab,
  chosenView,
  chosenWhen,
  chosenWorkspace,
  inboxAddress,
  keepForApproval,
  leadToChange,
  showChange,
  showInbox,
  showTab,
  showWorkspace,
  watchWorkspaces,
  workspacesChanged,
} from './workspaces-state.js'

const when = (iso) => {
  const at = new Date(iso)
  return Number.isNaN(at.getTime()) ? '' : at.toLocaleString()
}

const changeWords = (change) =>
  change.kind === 'made' ? 'made here' : change.kind === 'changed' ? 'changed' : `to ${change.kind}`

/** A field as a person names it: `seoNoindex|es` reads "Seo noindex (es)". */
const fieldName = (field) => {
  const text = String(field)
  if (text === '@name') return 'Name'
  if (text === '@template') return 'Template'
  if (text.startsWith('@name:')) return `Name (${text.slice(6)})`
  const [alias, culture, segment] = text.split('|')
  const words = alias
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .toLowerCase()
  const where = [culture, segment].filter(Boolean).join(', ')
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}${where ? ` (${where})` : ''}`
}

/** A value that can be read as it is, or undefined for one too rich to show in a line. */
const plainValue = (value) => {
  if (value === null || value === undefined || value === '') return '(empty)'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'number') return String(value)
  if (typeof value !== 'string') return undefined
  return value.length > 600 ? `${value.slice(0, 600)}…` : value
}

const PENDING_SAYS = {
  move: 'Moved to another place in the tree.',
  sort: 'Put in another order among the pages beside it.',
  trash: 'Deleted: it goes to the recycle bin in Main.',
  delete: 'Deleted for good.',
  gone: 'It is no longer in Main.',
  orphaned: 'It is at the top level now.',
}

/** What a merge does to a file of the site, from what the workspace and Main hold of it. */
const fileSays = (file) =>
  file.mine === null || file.mine === undefined
    ? 'Removed.'
    : file.base === null || file.base === undefined
      ? 'New.'
      : 'Changed.'

const PENDING_WORDS = {
  move: 'Moved',
  sort: 'Put in another order',
  trash: 'Deleted',
  delete: 'Deleted',
  gone: 'Gone from Main',
  orphaned: 'Has lost its place',
}

/** What a merge does to a page, in words: its name and how many of its fields, never their aliases. */
const mergePageWords = (page) => {
  const changes = page.changes ?? []
  const named = changes.some((c) => c.startsWith('its name'))
  const template = changes.includes('its template')
  const fields = changes.filter((c) => !c.startsWith('its ')).length
  const what = [
    named ? 'name' : '',
    template ? 'template' : '',
    fields > 0 ? `${fields} field${fields === 1 ? '' : 's'}` : '',
  ].filter(Boolean)
  return [
    page.made
      ? 'New page'
      : what.length > 0
        ? `${what.join(', ').replace(/^./, (c) => c.toUpperCase())} changed`
        : 'Unchanged',
    page.publish ? 'goes live' : '',
    page.unpublish ? 'comes down' : '',
    page.stays ? 'stays down' : '',
  ]
    .filter(Boolean)
    .join(', ')
}

export default class CromboloWorkspacesPageElement extends UmbLitElement {
  static properties = {
    _ready: { state: true },
    _chosen: { state: true },
    _status: { state: true },
    _detail: { state: true },
    _merge: { state: true },
    _palette: { state: true },
    _hidden: { state: true },
    _opensReleases: { state: true },
  }

  #mine = { enabled: false }
  #workspaces = []
  #audienceFor
  #stop

  constructor() {
    super()
    this._ready = false
    this._chosen = 'main'
    this._status = ''
    this._detail = { members: [], changes: [] }
    this._merge = undefined
    this._hidden = new Set()
    this._opensReleases = false
    this.consumeContext(UMB_CURRENT_USER_CONTEXT, (user) => {
      this.observe(user?.currentUser, (person) => {
        this._opensReleases = person?.allowedSections?.includes(RELEASES_SECTION) ?? false
      })
    })
  }

  async connectedCallback() {
    super.connectedCallback()
    this.#stop = watchWorkspaces(async (what) => {
      if (leadToChange()) return
      if (what === 'chosen') this.#reached = undefined
      if (what === 'changed') await this.#list()
      await this.#choose(chosenWorkspace())
      this.requestUpdate()
    })
    this.#mine = await workspacesApi.mine().catch(() => this.#mine)
    if (leadToChange()) return
    if (this.#mine.enabled) {
      await this.#list()
      if (!atWorkspaces()) return
      if (chosenWorkspace() !== undefined) await this.#choose(chosenWorkspace())
      else showWorkspace(here()?.key ?? 'main', 'info', true)
    }
    this._ready = true
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.#stop?.()
  }

  async #list() {
    this.#workspaces = (await workspacesApi.every().catch(() => ({ items: [] }))).items ?? []
  }

  /** Story 1211: which of those Main lists may only be asked for, each read alone. */
  async #listAsks() {
    const listed = this.#workspaces
    const theirs = workspacesOnly(listed).filter((w) => w.state === 'open' && w.member)
    const alone = new Map(
      (await Promise.all(theirs.map(readAlone))).map((view) => [view?.key, view]),
    )
    if (listed !== this.#workspaces) return
    this.#workspaces = listed.map((w) => withAsk(w, alone.get(w.key)))
    this.requestUpdate()
  }

  #withAsk = keptAsk()

  #view() {
    return this.#withAsk(
      this.#workspaces.find((w) => w.key === this._chosen),
      this._detail?.alone,
    )
  }

  async #choose(key) {
    if (key !== this._chosen) {
      this._status = ''
      this._hidden = new Set()
    }
    this._chosen = this.#workspaces.some((w) => w.key === key) ? key : 'main'
    const view = this.#view()
    if (!view) {
      if (key && key !== 'main') void this.#published(key)
      this._detail = { members: [], changes: [] }
      this._merge = undefined
      void this.#listAsks()
      return
    }
    // Story 1149: one with no workspace has its page among the changes, and its request is followed here.
    const change = chosenView() === 'request' ? undefined : changeOf(view)
    if (change) return atWorkspaces() ? showChange(change, true) : undefined
    if (chosenView() === 'changes') return this.#plan(view)
    this._merge = undefined
    const [members, changes, files, records, link, alone] = await Promise.all([
      workspacesApi.members(view.key).catch(() => ({ items: [], groups: [] })),
      workspacesApi.changes(view.key).catch(() => ({ items: [] })),
      workspacesApi.listedFiles(view.key).catch(() => ({ changes: [] })),
      workspacesApi.records(view.key).catch(() => ({ items: [], kinds: [] })),
      view.linked ? workspacesApi.link(view.key).catch(() => ({ link: null })) : { link: null },
      workspacesApi.view(view.key).catch(() => undefined),
    ])
    if (this._chosen === view.key)
      this._detail = {
        members: members.items ?? [],
        groups: members.groups ?? [],
        changes: changes.items ?? [],
        // Story 723: what Merge counts, its files with its pages.
        held: heldCount(changes, files),
        records: { items: records.items ?? [], kinds: records.kinds ?? [] },
        link: link.link ?? null,
        alone,
      }
  }

  /** Leads the address of one published since to the page of what it published. */
  async #published(key) {
    const change = await changesApi.one(key).catch(() => undefined)
    const published = change?.stands === 'published' || change?.stands === 'undone'
    if (published && atWorkspaces() && chosenWorkspace() === key) showChange(change.id, true)
  }

  /** Story 734: Clear, the person's own temporary records in it destroyed, once asked. */
  async #clearRecords(view) {
    const yes = await ask(this, {
      headline: 'Clear temporary records?',
      content: `Your temporary records in ${view.name} are deleted.`,
      confirmLabel: 'Clear',
    })
    if (!yes) return
    try {
      await workspacesApi.clearRecords(view.key)
      this._status = 'Temporary records cleared.'
    } catch (error) {
      this._status = error.message
    }
    await this.#choose(view.key)
  }

  #toggle(kind) {
    const hidden = new Set(this._hidden)
    if (hidden.has(kind)) hidden.delete(kind)
    else hidden.add(kind)
    this._hidden = hidden
  }

  #changesTab(view, changes) {
    return changes.length === 0
      ? html`<p class="hint">None yet.</p>`
      : html`<ul class="changes">
          ${changes.map(
            (change) =>
              html`<li>
                <strong>${change.name}</strong>
                <span class="hint">${changeWords(change)}</span>
                ${
                  offersUndo(view, change)
                    ? html`<button
                        type="button"
                        class="link"
                        @click=${() => this.#undo(view, change)}
                      >
                        ${UNDO_LABEL}
                      </button>`
                    : nothing
                }
              </li>`,
          )}
        </ul>`
  }

  #recordsTab(view) {
    const { items, kinds } = this._detail.records ?? { items: [], kinds: [] }
    if (items.length === 0) return html`<p class="hint">None yet.</p>`
    const shown = shownRecords(items, this._hidden)
    return html`<div class="records-bar">
        <div class="filters" role="group" aria-label="Show">
          ${recordToggles(kinds, this._hidden).map(
            (toggle) => html`<button
              type="button"
              class="pill"
              aria-pressed=${toggle.on ? 'true' : 'false'}
              @click=${() => this.#toggle(toggle.kind)}
            >${toggle.label} <span class="count">${toggle.count}</span></button>`,
          )}
        </div>
        <uui-button look="outline" label="Clear" @click=${() => this.#clearRecords(view)}>Clear</uui-button>
      </div>
      <ul class="changes records">
        ${shown.map(
          (record) =>
            html`<li>
              <strong>${record.name}</strong>
              <span class="hint">${recordWords(record)}</span>
            </li>`,
        )}
      </ul>`
  }

  #tabs(view, changes) {
    const tab = chosenTab()
    const records = this._detail.records?.items.length ?? 0
    const tabs = [
      { id: 'changes', label: 'Changes', count: changes.length },
      { id: 'records', label: 'Temporary records', count: records },
    ]
    return html`<uui-tab-group class="tabs">
        ${tabs.map(
          (t) => html`<uui-tab
            label=${t.label}
            ?active=${tab === t.id}
            @click=${() => showTab(view.key, t.id)}
          ><span>${t.label} <span class="tab-count">${t.count}</span></span></uui-tab>`,
        )}
      </uui-tab-group>
      <div class="tab-panel" role="tabpanel" aria-label=${tab === 'records' ? 'Temporary records' : 'Changes'}>
        ${tab === 'records' ? this.#recordsTab(view) : this.#changesTab(view, changes)}
      </div>`
  }

  /** Every change it would make, for its own view. */
  async #plan(view) {
    const [plan, diff] = await Promise.all([
      workspacesApi.plan(view.key).catch((error) => ({ refusals: [error.message] })),
      workspacesApi.diff(view.key).catch(() => ({})),
    ])
    if (this._chosen === view.key) this._merge = { key: view.key, plan, diff }
  }

  /** What was done in *Scheduling*: once published, the change's page; else its page as it is now. */
  #scheduled(view, { did, changeId, forApproval = [] }) {
    if (did === 'declined') return showInbox()
    if (did !== 'published') return showWorkspace(view.key)
    if (changeId) {
      keepForApproval(changeId, forApproval)
      return location.assign(changeAddress(changeId))
    }
    showWorkspace('main', 'info', true)
    location.reload()
  }

  /** The address a workspace is published or sent at brings *Scheduling* into view, once. */
  #reached

  updated(changed) {
    super.updated(changed)
    const view = chosenView()
    const when = chosenWhen()
    const at = view === 'publish' || view === 'send' ? `${this._chosen} ${view} ${when}` : undefined
    if (at === this.#reached) return
    const section = at ? this.renderRoot.querySelector('crombolo-scheduling') : undefined
    if (at && !section) return
    this.#reached = at
    section?.reach(when)
  }

  async #save(change, saved = 'Saved.') {
    try {
      await change()
      workspacesChanged()
      this._status = saved
    } catch (error) {
      this._status = error.message
    }
  }

  /** Story 677: one change put back as Main has it, once the person has said so. */
  async #undo(view, change) {
    try {
      const item = { name: change.name, item: { page: change.key } }
      if (await undoChange(this, view.key, item)) workspacesChanged()
    } catch (error) {
      this._status = error.message
    }
  }

  #enter(view) {
    switchWorkspace(view?.key ?? 'main').catch((error) => {
      this._status = error.message
    })
  }

  /** The tab's workspace is closed: it is in none chosen from here, left where it is. */
  #leaveClosed() {
    return switchWorkspace(null, { force: true, reopen: false }).catch(() => {})
  }

  async #delete(view) {
    if (!(await deleteWorkspace(this, view))) return
    showWorkspace('main')
    workspacesChanged()
  }

  #rename(event, view) {
    const name = event.currentTarget.value.trim()
    if (!name || name === view.name) {
      event.currentTarget.value = view.name
      return
    }
    return this.#save(() => workspacesApi.rename(view.key, name), 'Renamed.')
  }

  /**
   * The owner's choice of who sees a workspace, built once for it and kept across renders,
   * so typing in its boxes survives each save; the facts are read again after each.
   */
  #audience(view) {
    if (this.#audienceFor?.key === view.key && this.#audienceFor.loaded)
      return this.#audienceFor.node
    if (this.#audienceFor?.key !== view.key) {
      this.#audienceFor = { key: view.key, loaded: false, node: html`<p class="hint">Loading…</p>` }
      workspacesApi
        .members(view.key)
        .catch(() => ({ items: [], groups: [] }))
        .then((members) => {
          if (this.#audienceFor?.key !== view.key) return
          const shared = sharedFrom(members)
          this.#audienceFor = {
            key: view.key,
            loaded: true,
            node: audienceEditor(
              view.visibility,
              shared,
              workspaceTarget(view, () => {
                workspacesChanged()
              }),
              (said) => {
                this._status = said
              },
            ),
          }
          this.requestUpdate()
        })
    }
    return this.#audienceFor.node
  }

  #describe(event, view) {
    event.preventDefault()
    const description = new FormData(event.currentTarget).get('description')
    return this.#save(() => workspacesApi.describe(view.key, String(description ?? '')))
  }

  /** Story 790: put in a release, or taken out of the one it is in. */
  async #release(workspace) {
    this._status = ''
    try {
      if (!workspace.release) return await addToRelease(this, workspace)
      const release = await releasesApi.view(workspace.release.key)
      await takeOut(this, release, workspace)
    } catch (error) {
      this._status = error.message
    }
  }

  /** Story 787: opened to change, once the person says so. */
  async #change(workspace) {
    this._status = ''
    try {
      await changeApproved(this, workspace)
    } catch (error) {
      this._status = error.message
    }
  }

  #grid() {
    const rows = mergeRows(workspacesOnly(this.#workspaces))
    if (rows.length === 0) return html`<p class="hint">No workspaces are open.</p>`
    return html`<uui-table aria-label="Workspaces">
      <uui-table-head>
        <uui-table-head-cell>Workspace</uui-table-head-cell>
        <uui-table-head-cell>Status</uui-table-head-cell>
        <uui-table-head-cell></uui-table-head-cell>
      </uui-table-head>
      ${rows.map(
        (row) => html`<uui-table-row>
          <uui-table-cell>
            <button
              type="button"
              class="name-chip"
              style=${`background:${row.colour};color:${inkOn(row.colour)}`}
              @click=${() => showWorkspace(row.key)}
            >${row.name}</button>
          </uui-table-cell>
          <uui-table-cell>
            ${
              row.status.tone === 'danger'
                ? html`<button
                    type="button"
                    class="status danger link"
                    title=${`Open ${row.name} to resolve them`}
                    @click=${() => showWorkspace(row.key)}
                  >
                    <uui-icon name=${row.status.icon}></uui-icon>${row.status.label}
                  </button>`
                : html`<span class=${`status ${row.status.tone}`}>
                    <uui-icon name=${row.status.icon}></uui-icon>${row.status.label}
                  </span>`
            }
          </uui-table-cell>
          <uui-table-cell class="actions">
            <uui-button
              look="primary"
              color="positive"
              compact
              label=${`${row.label} ${row.name}`}
              title=${row.merge.why}
              ?disabled=${!row.merge.enabled}
              @click=${() => showWorkspace(row.key, 'publish')}
            >${row.label}</uui-button>
          </uui-table-cell>
        </uui-table-row>`,
      )}
    </uui-table>`
  }

  #shared() {
    const inShared = !here()
    return html`<section class="detail">
        <div class="head">
          <span
            class=${inShared ? 'dot here' : 'dot'}
            title=${inShared ? 'You are here' : nothing}
            aria-label=${inShared ? 'You are here' : nothing}
            role=${inShared ? 'img' : nothing}
          ></span>
          <h2>Main</h2>
        </div>
        ${this.#grid()}
        ${this._status ? html`<p class="hint" role="status">${this._status}</p>` : nothing}
      </section>
      ${
        inShared
          ? html`<span slot="footer-info" class="hint">This tab is in Main.</span>`
          : actionButtons({
              kind: 'primary',
              label: 'Switch to Main',
              onClick: () => this.#enter(null),
            })
      }`
  }

  /** Its owner's choice of its colour, from the palette, or the one it is given. */
  async #chooseColour(view, colour) {
    this._palette = false
    try {
      await workspacesApi.colour(view.key, colour)
      await this.#list()
      workspacesChanged()
      this._status = 'Saved.'
    } catch (error) {
      this._status = error.message
    }
  }

  #colourPicker(view) {
    const now = colourOf(view.key)
    return html`<span class="colour">
      <button
        type="button"
        class="dot chooser"
        style=${`background:${now}`}
        aria-label="Choose its colour"
        title="Choose its colour"
        aria-expanded=${this._palette ? 'true' : 'false'}
        @click=${() => {
          this._palette = !this._palette
        }}
      ></button>
      ${
        this._palette
          ? html`<div class="palette" role="group" aria-label="Its colour">
              ${PALETTE.map(
                (colour, i) =>
                  html`<button
                    type="button"
                    class="swatch"
                    style=${`background:${colour}`}
                    aria-label=${PALETTE_NAMES[i]}
                    title=${PALETTE_NAMES[i]}
                    aria-pressed=${view.colour === colour ? 'true' : 'false'}
                    @click=${() => this.#chooseColour(view, colour)}
                  ></button>`,
              )}
              <button
                type="button"
                class="given"
                aria-pressed=${view.colour ? 'false' : 'true'}
                title="The colour it was given when made, rather than one chosen"
                @click=${() => this.#chooseColour(view, null)}
              >
                <span class="swatch" style=${`background:${givenColour(view.key)}`}></span> Automatic
              </button>
            </div>`
          : nothing
      }
    </span>`
  }

  #workspace(view) {
    const current = here()
    const owner = view.mine === true
    const inIt = current?.key === view.key
    const { changes, members, held, link } = this._detail
    const holds = held ?? changes.length
    const { remove } = controlsFor({ current: view, workspaces: this.#workspaces, changes: holds })
    const viewAll =
      holds > 0
        ? html`<button type="button" class="link" @click=${() => showWorkspace(view.key, 'changes')}>View all changes</button>`
        : nothing
    const asked = readsAsk(view)
    return html`<section class="detail">${asked ? html`<a class="back" href=${inboxAddress()}>${PAGE_WORDS.inbox}</a>` : nothing}<div class="head">
        ${owner ? this.#colourPicker(view) : html`<span class="dot" style=${`background:${colourOf(view.key)}`}></span>`}
        ${
          owner
            ? html`<input
                class="title"
                aria-label="Name"
                .value=${view.name}
                maxlength="255"
                @change=${(event) => this.#rename(event, view)}
              />`
            : html`<h2>${view.name}</h2>`
        }
        ${view.goLive ? goLiveTagged(view.goLive) : view.requested ? stateTagged(CHANGE_TAGS.requested) : view.approvedAt ? html`<uui-tag look="secondary" color="positive">${APPROVED_LABEL}</uui-tag>` : nothing}
      </div>
      ${asked ? html`<crombolo-publish-request .asks=${view.asks}></crombolo-publish-request>` : nothing}
      ${view.release ? html`<div class="in-release">In release ${this._opensReleases ? html`<a href=${releasesHref({ key: view.release.key })}>${view.release.name}</a>` : view.release.name}</div>` : nothing}
      ${view.approvedAt && !view.goLive ? html`<crombolo-approved-workspace .workspace=${view}></crombolo-approved-workspace>` : nothing}
      ${
        view.conflicts === 0 && holds > 0
          ? html`<div class="conflict clear" role="status">
              <strong>No conflicts with Main</strong>
              ${viewAll}
            </div>`
          : nothing
      }
      ${
        view.conflicts > 0 && !view.approvedAt && !view.goLive
          ? html`<div class="conflict" role="status">
              <strong>${view.conflicts} conflict${view.conflicts === 1 ? '' : 's'} with Main</strong>
              ${view.member ? html`<button type="button" class="link" @click=${() => showWorkspace(view.key, 'publish')}>Resolve</button>` : nothing}
              ${viewAll}
            </div>`
          : nothing
      }
      ${
        link?.conflicts > 0
          ? html`<div class="conflict" role="status">
              <strong>${link.conflicts} conflict${link.conflicts === 1 ? '' : 's'} with ${link.site.name}</strong>
              ${view.member ? html`<button type="button" class="link" @click=${() => showWorkspace(view.key, 'publish')}>Resolve</button>` : nothing}
            </div>`
          : nothing
      }
      ${
        owner
          ? html`<form @submit=${(event) => this.#describe(event, view)}>
              <label for="description">Description</label>
              <textarea id="description" name="description" rows="3" maxlength="1000" placeholder="What it is for" .value=${view.description ?? ''}></textarea>
              <uui-button type="submit" look="primary" label="Save description">Save description</uui-button>
            </form>`
          : html`<div class="field"><span class="label">Description</span><p>${view.description ?? 'It has no description.'}</p></div>`
      }
      <div class="field">
        <span class="label">Shared with</span>
        ${owner ? this.#audience(view) : html`<p>${whoSees(view, this._detail.groups ?? [], members)}.</p>`}
      </div>
      <div class="facts">
        ${workspaceFacts(view, members, changes.length, when, this._detail.groups ?? [], link).map(
          (fact) =>
            html`<div class="fact">
              <span class="hint">${fact.label}</span>
              <strong>${fact.who ? personOf(fact.who) : fact.value}</strong>
              <span class="hint">${fact.note}</span>
            </div>`,
        )}
      </div>
      <div class="field wide">${this.#tabs(view, changes)}</div>
      <crombolo-scheduling
        .workspace=${view}
        .done=${(what) => this.#scheduled(view, what)}
      ></crombolo-scheduling></section>
      <span slot="footer-info" class="hint" role="status">${this._status || (inIt ? 'This tab is in this workspace.' : '')}</span>
      ${actionButtons(
        !view.requested && {
          kind: 'danger',
          label: 'Delete',
          title: remove.why ?? `Delete ${view.name}`,
          disabled: !remove.enabled,
          onClick: () => this.#delete(view),
        },
        // Story 668: once sent for approval, its request is followed.
        view.sent &&
          !view.requested && {
            kind: 'secondary',
            label: VIEW_REQUEST,
            onClick: () => showWorkspace(view.key, 'request'),
          },
        // Story 790: put in a release, or taken out of the one it is in.
        view.mayRelease && {
          kind: 'secondary',
          label: view.release ? RELEASE_WORDS.takeOut : RELEASE_WORDS.addTo,
          onClick: () => this.#release(view),
        },
        // Story 787: approved and waiting, it may be opened to change.
        view.approvedAt &&
          view.member && {
            kind: 'secondary',
            label: CHANGE_LABEL,
            onClick: () => this.#change(view),
          },
        !inIt &&
          view.member && {
            kind: 'primary',
            label: 'Switch to this workspace',
            onClick: () => this.#enter(view),
          },
      )}`
  }

  /** Story 893: said in place of the values of an item this person may not open. */
  #unseen(item, style = 'hint') {
    return html`<p class=${style}>You may not see "${item.name}".</p>`
  }

  /** Every change it would make, each before and after. */
  #allChanges(view) {
    const { plan, diff } = this._merge
    const toSettle = (plan.conflicts ?? []).length + (plan.linked ?? []).length
    const arriving = (plan.pages ?? []).filter((p) => p.arrives).map((p) => p.name)
    const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
    const pending = plan.pending ?? []
    // Story 645: the actions it changes, apart from its other files.
    const actionRows = changedActionRows(diff.actions)
    const actionPaths = new Set((diff.actions ?? []).map((a) => a.path))
    const otherFiles = (diff.files ?? []).filter((f) => !actionPaths.has(f.path))
    const items = (plan.pages?.length ?? 0) + pending.length + otherFiles.length + actionRows.length
    return html`<section class="detail"><div class="merge">
      <button type="button" class="link back" @click=${() => showWorkspace(view.key)}>
        ← ${view.name}
      </button>
      <div class="head">
        <span class="dot" style=${`background:${colourOf(view.key)}`}></span>
        <h2>Changes in ${view.name}</h2>
      </div>
      <div class="chips">
        ${plan.pages?.length > 0 ? html`<span class="chip">${count(plan.pages.length, 'page')}</span>` : nothing}
        ${pending.length > 0 ? html`<span class="chip">${count(pending.length, 'move or delete', 'moves or deletes')}</span>` : nothing}
        ${toSettle > 0 ? html`<span class="chip warn">${count(toSettle, 'conflict')}</span>` : nothing}
      </div>
      ${(plan.refusals ?? []).map((says) => html`<crombolo-callout kind="warning">${says}</crombolo-callout>`)}
      ${
        arriving.length > 0
          ? html`<crombolo-callout kind="warning">${LIVE_WORDS.arrives(arriving)}</crombolo-callout>`
          : nothing
      }
      ${routesSection(diff.routes)}
      ${middlewareSection(diff.middleware)}
      ${
        actionRows.length > 0
          ? html`<div class="field wide actions">
              <h3>Actions</h3>
              <p class="hint">Anyone can send to these from the site.</p>
              <ul class="action-list">
                ${actionRows.map(
                  (a) =>
                    html`<li class="card"><code>${a.id}</code><uui-tag look="secondary">${a.says}</uui-tag></li>`,
                )}
              </ul>
            </div>`
          : nothing
      }
      ${
        // Story 723: its actions alone are listed above, so this is left out.
        items > 0 && items === actionRows.length
          ? nothing
          : html`<div class="field wide">
        <h3>What it changes <span class="hint">open one to see it before and after</span></h3>
        ${
          items === 0
            ? html`<p class="hint">Nothing: it holds no changes.</p>`
            : html`<div class="items">
                ${(plan.pages ?? []).map((p) => {
                  // Its name first, then its fields as the page has them.
                  const held = diff.pages?.find((d) => d.key === p.key)
                  const fields = [...(held?.fields ?? [])].sort(
                    (a, b) =>
                      Number(String(b.field).startsWith('@')) -
                      Number(String(a.field).startsWith('@')),
                  )
                  return html`<details class="item" ?open=${items === 1}>
                    <summary>
                      <strong class="what">${p.name}</strong>
                      <span class="hint">${mergePageWords(p)}</span>
                    </summary>
                    ${
                      held?.hidden
                        ? this.#unseen(p, 'says')
                        : fields.length === 0
                          ? html`<p class="says">${p.made ? 'A new page, with nothing in its fields yet.' : `${mergePageWords(p)}.`}</p>`
                          : html`<table>
                            <thead>
                              <tr>
                                <th scope="col">Field</th>
                                ${p.made ? nothing : html`<th scope="col">Before, in Main</th>`}
                                <th scope="col">${p.made ? 'In this workspace' : 'After, from this workspace'}</th>
                              </tr>
                            </thead>
                            <tbody>
                              ${fields.map((f) => {
                                const before = plainValue(f.theirs)
                                const after = plainValue(f.mine)
                                const shown =
                                  after !== undefined && (p.made || before !== undefined)
                                return html`<tr>
                                  <th scope="row">${fieldName(f.field)}</th>
                                  ${
                                    shown
                                      ? html`${p.made ? nothing : html`<td class="value">${before}</td>`}
                                          <td class="value">${after}</td>`
                                      : html`<td class="hint" colspan=${p.made ? 1 : 2}>
                                          ${p.made ? 'Filled in.' : 'Changed. It holds more than a line can show: open the page to see it.'}
                                        </td>`
                                  }
                                </tr>`
                              })}
                            </tbody>
                          </table>`
                    }
                  </details>`
                })}
                ${pending.map(
                  (p) =>
                    html`<details class="item">
                      <summary>
                        <strong class="what">${p.name ?? 'A page'}</strong>
                        <span class="hint">${PENDING_WORDS[p.kind] ?? p.kind}</span>
                      </summary>
                      <p class="says">${PENDING_SAYS[p.kind] ?? ''} ${p.conflict ?? ''}</p>
                    </details>`,
                )}
                ${otherFiles.map(
                  (f) =>
                    html`<details class="item">
                      <summary>
                        <strong class="what">${f.path}</strong>
                        <span class="hint">${fileSays(f).replace('.', '')}</span>
                      </summary>
                      <p class="says">
                        ${fileSays(f)} It is one of the site's types, templates or files: see it under
                        Structure or Code.
                      </p>
                    </details>`,
                )}
              </div>`
        }
      </div>`
      }
    </div></section>
      ${actionButtons({ kind: 'secondary', label: 'Back', onClick: () => showWorkspace(view.key) })}`
  }

  render() {
    if (!this._ready || !this.#mine.enabled) return nothing
    const view = this.#view()
    if (view && chosenView() === 'request')
      return html`<crombolo-workspace-request .workspace=${view}></crombolo-workspace-request>`
    const all = view && this._merge?.key === view.key && chosenView() === 'changes'
    return html`<umb-body-layout>
      ${all ? this.#allChanges(view) : view ? this.#workspace(view) : this.#shared()}
    </umb-body-layout>`
  }

  static styles = [
    filterPillStyles,
    ...routesSectionStyles,
    css`
    .tabs {
      --uui-tab-group-gap: 18px;
      border-bottom: 1px solid var(--uui-color-border);
    }
    .tab-count {
      margin-left: var(--uui-size-space-2, 6px);
      color: var(--uui-color-text-alt);
      font-size: var(--uui-type-small-size);
    }
    .tab-panel {
      padding-top: var(--uui-size-space-4, 12px);
    }
    .records-bar {
      display: flex;
      align-items: flex-start;
      gap: var(--uui-size-space-4, 12px);
    }
    .records-bar .filters {
      flex: 1;
      padding-left: 0;
    }
    :host {
      display: block;
      height: 100%;
    }
    .dot.here {
      border-color: transparent;
      background: var(--uui-color-positive, #2e7d32);
    }
    .name-chip {
      padding: 2px var(--uui-size-space-3, 9px);
      border: none;
      border-radius: var(--uui-border-radius, 3px);
      font: inherit;
      font-weight: 600;
      cursor: pointer;
    }
    .status {
      display: inline-flex;
      align-items: center;
      gap: var(--uui-size-space-2, 6px);
    }
    .status.danger uui-icon {
      color: var(--uui-color-danger-standalone);
    }
    .status.warning uui-icon {
      color: var(--uui-color-warning-standalone);
    }
    .status.positive uui-icon {
      color: var(--uui-color-positive);
    }
    uui-table-cell.actions {
      text-align: right;
    }
    .dot {
      flex: none;
      width: 14px;
      height: 14px;
      border-radius: 50%;
      border: 1px solid var(--uui-color-border-emphasis, var(--uui-color-border));
      box-sizing: border-box;
    }
    [slot='footer-info'] {
      padding-left: var(--uui-size-layout-1);
    }
    .hint {
      color: var(--uui-color-text-alt);
      font-size: var(--uui-type-small-size);
      font-weight: 400;
    }
    .detail {
      box-sizing: border-box;
      padding: var(--uui-size-layout-1) var(--uui-size-layout-2);
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-5);
      max-width: 900px;
    }
    .head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--uui-size-space-3);
    }
    h2,
    .title {
      margin: 0;
      font: inherit;
      font-size: var(--uui-type-h4-size);
      font-weight: 700;
    }
    .title {
      flex: 1 1 240px;
      max-width: 380px;
      padding: var(--uui-size-space-2) var(--uui-size-space-3);
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius);
      background: var(--uui-color-surface);
      color: inherit;
    }
    .conflict.clear {
      border-color: var(--uui-color-positive-standalone, var(--uui-color-border));
    }
    .conflict {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--uui-size-space-3);
      padding: var(--uui-size-space-3) var(--uui-size-space-4);
      border: 1px solid var(--uui-color-warning-standalone, var(--uui-color-border));
      border-radius: var(--uui-border-radius);
      background: var(--uui-color-surface);
    }
    .conflict .link {
      margin-left: auto;
    }
    form,
    .field {
      display: grid;
      gap: var(--uui-size-space-2);
      justify-items: start;
    }
    label,
    .label {
      font-weight: 700;
    }
    textarea {
      box-sizing: border-box;
      width: 100%;
      font: inherit;
      padding: var(--uui-size-space-3);
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius);
      background: var(--uui-color-surface);
      color: inherit;
    }
    p {
      margin: 0;
    }
    .facts {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: var(--uui-size-space-4);
    }
    .fact {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-1);
      padding: var(--uui-size-space-4);
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius);
      background: var(--uui-color-surface);
    }
    .fact strong {
      overflow-wrap: anywhere;
    }
    .changes {
      width: 100%;
      margin: 0;
      padding: 0;
      list-style: none;
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius);
      background: var(--uui-color-surface);
    }
    .changes li {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-3);
      padding: var(--uui-size-space-3) var(--uui-size-space-4);
      border-top: 1px solid var(--uui-color-border);
    }
    .changes li:first-child {
      border-top: none;
    }
    .changes .link {
      margin-left: auto;
    }
    .merge {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-5);
    }
    .back {
      align-self: flex-start;
      text-decoration: none;
    }
    h3 {
      margin: 0;
      font-size: inherit;
      font-weight: 700;
    }
    .colour {
      position: relative;
      display: inline-flex;
    }
    .dot.chooser {
      padding: 0;
      cursor: pointer;
      outline-offset: 2px;
    }
    .palette {
      position: absolute;
      z-index: 5;
      top: calc(100% + 6px);
      left: -6px;
      display: grid;
      grid-template-columns: repeat(4, 24px);
      gap: 6px;
      padding: var(--uui-size-space-3);
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius);
      background: var(--uui-color-surface);
      box-shadow: var(--uui-shadow-depth-3, 0 4px 12px rgb(0 0 0 / 0.15));
    }
    .palette .swatch {
      width: 24px;
      height: 24px;
      border: 2px solid transparent;
      border-radius: 50%;
      padding: 0;
      cursor: pointer;
    }
    .palette .swatch[aria-pressed='true'] {
      border-color: var(--uui-color-text);
    }
    .palette .given {
      grid-column: 1 / -1;
      display: inline-flex;
      align-items: center;
      gap: var(--uui-size-space-2);
      border: none;
      background: none;
      padding: 0;
      font: inherit;
      font-size: var(--uui-type-small-size);
      color: var(--uui-color-text);
      cursor: pointer;
    }
    .palette .given .swatch {
      display: inline-block;
      width: 14px;
      height: 14px;
    }
    .palette .given[aria-pressed='true'] {
      font-weight: 700;
    }
    .in-release a {
      color: var(--uui-color-interactive-emphasis);
      font-weight: 700;
    }
    .chips {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: var(--uui-size-space-2);
    }
    .chip {
      padding: var(--uui-size-space-1) var(--uui-size-space-4);
      border: 1px solid var(--uui-color-border);
      border-radius: 14px;
      background: var(--uui-color-surface);
      font-size: var(--uui-type-small-size);
    }
    .chip.warn {
      border-color: var(--crombolo-terracotta-light, var(--uui-color-border));
      background: var(--crombolo-terracotta-tint, var(--uui-color-surface));
      font-weight: 600;
    }
    .wide {
      justify-items: stretch;
    }
    .card {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-3);
      padding: var(--uui-size-space-4);
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius);
      background: var(--uui-color-surface);
    }
    .value {
      overflow-wrap: anywhere;
      white-space: pre-wrap;
    }
    .action-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-2);
    }
    .action-list .card {
      flex-direction: row;
      align-items: center;
      justify-content: space-between;
      padding: var(--uui-size-space-3) var(--uui-size-space-4);
    }
    .items {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-2);
    }
    .item {
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius);
      background: var(--uui-color-surface);
    }
    summary {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-3);
      padding: var(--uui-size-space-3) var(--uui-size-space-4);
      cursor: pointer;
    }
    summary::before {
      content: '▸';
      color: var(--uui-color-text-alt);
    }
    details[open] > summary::before {
      content: '▾';
    }
    summary::-webkit-details-marker {
      display: none;
    }
    .says {
      padding: 0 var(--uui-size-space-4) var(--uui-size-space-4);
    }
    table {
      width: 100%;
      border-collapse: collapse;
      border-top: 1px solid var(--uui-color-border);
      table-layout: fixed;
    }
    th,
    td {
      padding: var(--uui-size-space-3) var(--uui-size-space-4);
      text-align: left;
      vertical-align: top;
      border-top: 1px solid var(--uui-color-border);
    }
    thead th {
      border-top: none;
      color: var(--uui-color-text-alt);
      font-size: var(--uui-type-small-size);
      font-weight: 700;
    }
    tbody th {
      width: 24%;
      font-weight: 600;
    }
    thead th:first-child {
      width: 24%;
    }
    .what {
      flex: none;
      width: 200px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .link {
      padding: 0;
      border: none;
      background: none;
      font: inherit;
      font-size: var(--uui-type-small-size);
      font-weight: 600;
      color: var(--uui-color-interactive);
      cursor: pointer;
      text-decoration: underline;
    }
  `,
  ]
}

customElements.define('crombolo-workspaces-page', CromboloWorkspacesPageElement)
