/**
 * The workspace chosen in the list at Workspaces: what it is for, who sees it, who made
 * it and when, who it is shared with, and below, as tabs, what it changed and the temporary
 * records the person's own visits to its site made (story 734). Its owner renames it, says
 * what it is for and who sees it; it is entered, merged, shared and deleted from here.
 * Main, chosen there, says what Main is.
 */
import { UMB_CURRENT_USER_CONTEXT } from '@umbraco-cms/backoffice/current-user'
import { DocumentService } from '@umbraco-cms/backoffice/external/backend-api'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { changedActionRows } from './actions-model.js'
import { callerOf } from './api.js'
import { ask } from './ask.js'
import { undoPublished } from './change-undo.js'
import './comments-count.js'
import { UNDO_WORDS, undoneLine } from './change-undo-model.js'
import { actionButtons } from './dialog-actions.js'
import { filterPillStyles } from './filter-pills.js'
import { middlewareSection } from './middleware-changes.js'
import { addToRelease, takeOut } from './release-parts.js'
import { releasesApi } from './releases-client.js'
import { RELEASES_SECTION } from './releases-count.js'
import { RELEASE_WORDS } from './releases-model.js'
import { releasesHref } from './releases-state.js'
import { routesSection, routesSectionStyles } from './route-changes.js'
import { lostRoutes } from './routes-model.js'
import { changeApproved } from './workspace-approved.js'
import { switchWorkspace } from './workspace-choosing.js'
import {
  agreedOf,
  binLink,
  colourOf,
  controlsFor,
  fileLink,
  givenColour,
  heldCount,
  inkOn,
  linkedValue,
  mergeRows,
  mergeSections,
  PALETTE,
  PALETTE_NAMES,
  stillTicked,
  toAccept,
  whoSees,
  workspaceFacts,
  workspacesApi,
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
import { alsoWords, LIVE_WORDS, shortNames } from './workspace-bar-model.js'
import {
  askPublish,
  goLiveAction,
  goLiveTagged,
  notesOf,
  publishReady,
} from './workspace-go-live.js'
import { goLiveButtons, publishedModel } from './workspace-go-live-model.js'
import { lossRows } from './workspace-losses-model.js'
import './workspace-losing-pages.js'
import { personOf } from './person.js'
import { readMarks } from './workspace-marks.js'
import { recordToggles, recordWords, shownRecords } from './workspace-records-model.js'
import {
  APPROVED_LABEL,
  CHANGE_LABEL,
  PUBLISH_LABEL,
  SEND_LABEL,
  VIEW_REQUEST,
} from './workspace-request-model.js'
import { UNDO_LABEL, undoChange } from './workspace-undo.js'
import {
  chosenChange,
  chosenTab,
  chosenView,
  chosenWorkspace,
  mergedAddress,
  showTab,
  showWorkspace,
  watchWorkspaces,
  workspacesChanged,
} from './workspaces-state.js'

/** What a merge sent for approval, kept in this tab for the summary it reloads into. */
const APPROVALS_KEY = 'crombolo.merge.approvals.'

const when = (iso) => {
  const at = new Date(iso)
  return Number.isNaN(at.getTime()) ? '' : at.toLocaleString()
}

const changeWords = (change) =>
  change.kind === 'made' ? 'made here' : change.kind === 'changed' ? 'changed' : `to ${change.kind}`

const mergeField = (field) =>
  String(field)
    .split('|')[0]
    .replace(/^@name/, 'Name')

/** A value as a person reads it: text as it is, anything else as it is stored, cut short. */
const mergeValue = (value) => {
  if (value === null || value === undefined || value === '') return '(empty)'
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  return text.length > 400 ? `${text.slice(0, 400)}…` : text
}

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

/** Story 793: a summary's row: its first names, or for what is no page, how many of each kind. */
const sectionSays = ({ kind, rows }) =>
  kind === 'files'
    ? alsoWords({
        images: rows.filter((r) => r.image).length,
        files: rows.filter((r) => r.of === 'media' && !r.image).length,
        paths: rows.flatMap((r) => r.path ?? []),
      })
    : shortNames(rows.map((r) => r.name))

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
    page.scheduled ? 'scheduled' : '',
  ]
    .filter(Boolean)
    .join(', ')
}

const readChange = callerOf('changes', {
  headers: { accept: undefined },
  reads: [],
  otherwise: 'That workspace could not be found.',
  strict: true,
})

export default class CromboloWorkspacesPageElement extends UmbLitElement {
  static properties = {
    _ready: { state: true },
    _chosen: { state: true },
    _status: { state: true },
    _detail: { state: true },
    _merge: { state: true },
    _summary: { state: true },
    _palette: { state: true },
    _hidden: { state: true },
    _opensReleases: { state: true },
    _person: { state: true },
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
        this._person = person
        this._opensReleases = person?.allowedSections?.includes(RELEASES_SECTION) ?? false
      })
    })
  }

  async connectedCallback() {
    super.connectedCallback()
    this.#stop = watchWorkspaces(async (what) => {
      if (what === 'changed') await this.#list()
      await this.#choose(chosenWorkspace())
      // A merge's summary is chosen by the address alone.
      this.requestUpdate()
    })
    this.#mine = await workspacesApi.mine().catch(() => this.#mine)
    if (this.#mine.enabled) {
      await this.#list()
      if (chosenWorkspace() !== undefined) await this.#choose(chosenWorkspace())
      // A merge's summary is shown where the address says, not moved to the tab's workspace.
      else if (!(chosenView() === 'published' && chosenChange()))
        showWorkspace(here()?.key ?? 'main', 'info', true)
    }
    this._ready = true
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.#stop?.()
  }

  #mergingKey

  async #list() {
    this.#workspaces = (await workspacesApi.list().catch(() => ({ items: [] }))).items ?? []
  }

  #view() {
    return this.#workspaces.find((w) => w.key === this._chosen)
  }

  async #choose(key) {
    if (key !== this._chosen) {
      this._status = ''
      this._hidden = new Set()
    }
    this._chosen = this.#workspaces.some((w) => w.key === key) ? key : 'main'
    const view = this.#view()
    if (!view) {
      this._detail = { members: [], changes: [] }
      this._merge = undefined
      return
    }
    if (chosenView() === 'publish' || chosenView() === 'changes') return this.#plan(view)
    this._merge = undefined
    const [members, changes, files, records, link] = await Promise.all([
      workspacesApi.members(view.key).catch(() => ({ items: [], groups: [] })),
      workspacesApi.changes(view.key).catch(() => ({ items: [] })),
      workspacesApi.listedFiles(view.key).catch(() => ({ changes: [] })),
      workspacesApi.records(view.key).catch(() => ({ items: [], kinds: [] })),
      view.linked ? workspacesApi.link(view.key).catch(() => ({ link: null })) : { link: null },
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
      }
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
                  view.member && change.key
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

  /** What merging it would do, read again after each conflict is settled. */
  async #plan(view) {
    // Being merged, it has no plan to read: the page moves on to what the merge did.
    if (this.#mergingKey === view.key) return
    const was = this._merge?.key === view.key ? this._merge : undefined
    try {
      const [plan, diff] = await Promise.all([
        workspacesApi.plan(view.key),
        workspacesApi.diff(view.key).catch(() => ({ pages: [], files: [] })),
      ])
      if (this._chosen !== view.key) return
      this._merge = {
        key: view.key,
        plan,
        diff,
        accepted: stillTicked(was, plan),
        settled: was?.settled ?? [],
        says: was?.says ?? '',
        done: false,
      }
    } catch (error) {
      this._merge = {
        key: view.key,
        plan: { pages: [], pending: [], conflicts: [], findings: [] },
        diff: { pages: [], files: [] },
        accepted: new Set(),
        settled: [],
        says: error.message,
        done: false,
      }
    }
  }

  async #settle(view, conflict, side) {
    try {
      if (conflict.site) await workspacesApi.answerLinked(view.key, conflict, side)
      else
        await workspacesApi.answer(view.key, conflict.key, conflict.field, side, conflict.against)
      this._merge = { ...this._merge, settled: [...this._merge.settled, { ...conflict, side }] }
    } catch (error) {
      this._merge = { ...this._merge, says: error.message }
    }
    await this.#plan(view)
    workspacesChanged()
  }

  /** Story 457: a staged workspace rejected whole. */
  async #reject(view) {
    const yes = await ask(this, {
      headline: `Reject ${view.name}?`,
      content: 'The changes it holds are discarded, and nothing of them reaches Main.',
      confirmLabel: 'Reject',
    })
    if (!yes) return
    try {
      await workspacesApi.discard(view.key)
    } catch (error) {
      this._merge = { ...this._merge, says: error.message }
      return
    }
    if (here()?.key === view.key) await this.#leaveClosed()
    workspacesChanged()
    showWorkspace('main')
  }

  /**
   * Story 458: a staged workspace rejected, and this site's changes behind its conflicts
   * downloaded as one change, to be staged where its changes were made.
   */
  async #sendBack(view) {
    const yes = await ask(this, {
      headline: `Reject ${view.name} and send it back?`,
      content:
        "The changes it holds are discarded, and this site's changes behind its conflicts download as one change. Stage that where the changes were made, settle it there, and send what it publishes back here.",
      confirmLabel: 'Reject and send back',
    })
    if (!yes) return
    let sent
    try {
      sent = await workspacesApi.sendBack(view.key)
    } catch (error) {
      this._merge = { ...this._merge, says: error.message }
      return
    }
    const link = document.createElement('a')
    link.href = URL.createObjectURL(sent.blob)
    link.download = sent.filename
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
    if (here()?.key === view.key) await this.#leaveClosed()
    workspacesChanged()
    showWorkspace('main')
  }

  /** Story 457: a staged workspace opened to work in, so its conflicts are settled here. */
  async #workIn(view) {
    try {
      await workspacesApi.editable(view.key)
    } catch (error) {
      this._merge = { ...this._merge, says: error.message }
      return
    }
    workspacesChanged()
    location.reload()
  }

  #accept(id, yes) {
    const accepted = new Set(this._merge.accepted)
    if (yes) accepted.add(id)
    else accepted.delete(id)
    this._merge = { ...this._merge, accepted }
  }

  /** Story 788: given a time instead, and shown with it. */
  async #schedule(view, at, accept) {
    try {
      await workspacesApi.schedule(view.key, at, accept)
      workspacesChanged()
      readMarks()
      showWorkspace(view.key)
    } catch (error) {
      this._merge = {
        ...this._merge,
        says: [error.message, ...(error.body?.blockers ?? error.body?.refusals ?? [])].join(' '),
      }
      await this.#plan(view)
    }
  }

  async #mergeNow(view) {
    const { plan, diff } = this._merge
    const chosen = await askPublish(view.name, plan, diff.files, diff.routes)
    if (!chosen) return
    const accept = [...agreedOf(plan, this._merge.accepted), ...chosen.accept]
    if (chosen.at) return this.#schedule(view, chosen.at, accept)
    this._merge = { ...this._merge, says: 'Publishing…' }
    this.#mergingKey = view.key
    try {
      const done = await workspacesApi.merge(view.key, accept)
      // The workspace is closed: a tab that was in it is in Main from here.
      if (here()?.key === view.key) await this.#leaveClosed()
      if (done.changeId) {
        // What went for approval is known only here: kept for the summary it reloads into.
        try {
          sessionStorage.setItem(
            `${APPROVALS_KEY}${done.changeId}`,
            JSON.stringify((done.forApproval ?? []).map((p) => p.key)),
          )
        } catch {}
        location.assign(mergedAddress(done.changeId))
        return
      }
      this._merge = { ...this._merge, done: true, says: 'Published.' }
      setTimeout(() => {
        showWorkspace('main', 'info', true)
        location.reload()
      }, 900)
    } catch (error) {
      this.#mergingKey = undefined
      this._merge = {
        ...this._merge,
        says: [error.message, ...(error.body?.blockers ?? [])].join(' '),
      }
      await this.#plan(view)
    }
  }

  /** A past merge's summary: its recorded change, and the pages it touched as they are now. */
  async #loadSummary(id) {
    this._summary = { id, loading: true }
    try {
      const change = await readChange(`/${encodeURIComponent(id)}?undo=true`)
      const keys = [...new Set((change.pageChanges ?? []).map((p) => p.key))]
      const [found, addresses] = keys.length
        ? await Promise.all([
            DocumentService.getItemDocument({ query: { id: keys } }).then((r) => r.data ?? []),
            DocumentService.getDocumentUrls({ query: { id: keys } })
              .then((r) => r.data ?? [])
              .catch(() => []),
          ])
        : [[], []]
      const items = new Map(
        found.map((d) => [
          String(d.id).toLowerCase(),
          {
            name: d.variants?.[0]?.name,
            trashed: d.isTrashed,
            published: (d.variants ?? []).some((v) => String(v.state).startsWith('Published')),
          },
        ]),
      )
      const urls = new Map(
        addresses.map((a) => [
          String(a.id).toLowerCase(),
          a.urlInfos?.find((u) => u.url && !u.url.startsWith('#'))?.url,
        ]),
      )
      let forApproval = []
      try {
        forApproval = JSON.parse(sessionStorage.getItem(`${APPROVALS_KEY}${id}`) ?? '[]')
      } catch {}
      // Story 788: one published at a time says which, and who set it.
      const { wentLive } = change.workspaceKey
        ? await workspacesApi.view(change.workspaceKey).catch(() => ({}))
        : {}
      if (this._summary?.id !== id) return
      this._summary = {
        id,
        change,
        wentLive,
        sections: mergeSections(change, items, forApproval),
        urls,
      }
    } catch (error) {
      if (this._summary?.id === id) this._summary = { id, says: error.message }
    }
  }

  #mergedRow(section, row, urls, edit) {
    const at = (path) => new URL(path, document.baseURI).pathname
    if (row.path)
      return html`<li>
        <span class="what">${row.path}</span>
        <a href=${at(fileLink(row.path))}>Open</a>
      </li>`
    const open =
      row.of === 'media'
        ? at(`section/media/workspace/media/edit/${row.key}`)
        : row.of === 'element'
          ? at(`section/library/workspace/element/edit/${row.key}`)
          : edit(row.key)
    const bin = binLink(row, this._person)
    return html`<li>
      <span class="what">${row.name}${row.made ? html` <span class="hint">new</span>` : nothing}${row.below ? html` <span class="hint">with ${row.below} below it</span>` : nothing}</span>
      ${
        section.kind === 'deleted'
          ? bin
            ? html`<a href=${at(bin)}>Recycle bin</a>`
            : nothing
          : html`<a href=${open}>Open</a>
              ${
                section.kind === 'published' && urls.get(row.key)
                  ? html`<a href=${urls.get(row.key)} target="_blank" rel="noopener">View on site</a>`
                  : nothing
              }
              ${section.kind === 'approval' ? html`<a href=${at('section/inbox')}>Inbox</a>` : nothing}`
      }
    </li>`
  }

  #merged(id) {
    if (this._summary?.id !== id) {
      this.#loadSummary(id)
      return html`<section class="detail"><p class="hint">Loading…</p></section>`
    }
    const { change, sections, urls, says, loading, wentLive } = this._summary
    if (loading) return html`<section class="detail"><p class="hint">Loading…</p></section>`
    if (says) return html`<section class="detail"><p>${says}</p></section>`
    const name = (change.name ?? 'A workspace')
      .replace(/^(?:Merged|Published)\s+/i, '')
      .replace(/^"|"$/g, '')
    const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
    const pages = sections.filter((x) => x.kind !== 'files').reduce((n, x) => n + x.rows.length, 0)
    const files = sections.find((x) => x.kind === 'files')?.rows.length ?? 0
    const edit = (key) =>
      new URL(`section/content/workspace/document/edit/${key}`, document.baseURI).pathname
    const undone = change.status === 'reverted'
    const timed = wentLive && publishedModel(wentLive, change.finishedAt ?? change.startedAt)
    return html`<section class="detail"><div class="merge summary">
        <button type="button" class="link back" @click=${() => showWorkspace('main')}>← Workspaces</button>
        <div class="head">
          <span class="dot" style=${change.workspaceKey ? `background:${colourOf(change.workspaceKey)}` : ''}></span>
          <h2>${name}</h2>
          ${
            undone
              ? html`<span class="merged-badge undone">${UNDO_WORDS.undone}</span>`
              : html`<span class="merged-badge"><uui-icon name="icon-check"></uui-icon> Published</span>`
          }
        </div>
        ${
          undone
            ? html`<p class="hint">${undoneLine(change.undone, when)}</p>`
            : timed
              ? html`<p><strong>${name}</strong> ${timed.published}</p>
                <p class="hint">${timed.scheduled} ${personOf(timed.by)}</p>`
              : html`<p class="hint">
                  Published ${when(change.finishedAt ?? change.startedAt)}${change.publishedBy ? html` by ${personOf(change.publishedBy)}` : nothing}
                </p>`
        }
        <div class="chips">
          <span class="chip">${count(pages, 'page')}</span>
          ${files > 0 ? html`<span class="chip">${count(files, 'file')}</span>` : nothing}
          ${change.workspaceKey ? html`<crombolo-workspace-talk .workspaceKey=${change.workspaceKey}></crombolo-workspace-talk>` : nothing}
        </div>
        ${
          sections.length === 0
            ? html`<p>It held no changes, so nothing in Main changed.</p>`
            : html`<div class="merged-rows">${sections.map(
                (section) => html`<details>
                  <summary><strong>${section.title}</strong><span>${sectionSays(section)}</span></summary>
                  <ul class="merged-list">
                    ${section.rows.map((row) => this.#mergedRow(section, row, urls, edit))}
                  </ul>
                </details>`,
              )}</div>`
        }
        ${this._status ? html`<p class="hint" role="status">${this._status}</p>` : nothing}
      </div></section>
      ${actionButtons(
        {
          kind: 'secondary',
          label: 'See it in History',
          href: new URL('section/settings/dashboard/changes', document.baseURI).pathname,
        },
        change.mayUndo && {
          kind: 'danger',
          label: UNDO_WORDS.undo,
          onClick: () => this.#undoPublished(id, name),
        },
        { kind: 'primary', label: 'Back to Main', onClick: () => showWorkspace('main') },
      )}`
  }

  /** Story 833: what it published put back, or a workspace opened that holds it as it was. */
  async #undoPublished(id, name) {
    this._status = ''
    try {
      const done = await undoPublished(id, name)
      if (!done) return
      workspacesChanged()
      if (done.undoWorkspace) return showWorkspace(done.undoWorkspace.key)
      this._summary = undefined
      this._status = (done.warnings ?? []).join(' ')
    } catch (error) {
      this._status = error.message
    }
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

  /** Story 787: one approved, or not published at its time, published by hand. */
  async #publish(workspace) {
    this._status = ''
    try {
      await publishReady(workspace)
    } catch (error) {
      this._status = error.message
    }
  }

  /** Story 788: its time changed or taken off, or one it passed by published. */
  async #goLive(action, workspace) {
    this._status = ''
    try {
      await goLiveAction(action, workspace)
    } catch (error) {
      this._status = error.message
    }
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

  /** Merges a workspace with no conflicts from Main's grid; what must be settled first opens its merge. */
  async #mergeFromGrid(row) {
    // Story 769: an address that goes, or a protection turned off, is said in the merge itself.
    const [{ routes = [], middleware = [], files = [] }, plan] = await Promise.all([
      workspacesApi.diff(row.key).catch(() => ({})),
      workspacesApi.plan(row.key).catch(() => undefined),
    ])
    // Story 771: so is what changes of the middleware, which may run on every page.
    if (middleware.length > 0 || routes.some((route) => route.accept || route.off.length > 0))
      return showWorkspace(row.key, 'publish')
    if (!plan || plan.refusals?.length > 0) return showWorkspace(row.key, 'publish')
    const chosen = await askPublish(row.name, plan, files, [], { says: notesOf(plan) })
    if (!chosen) return
    this._status = chosen.at ? '' : `Publishing ${row.name}…`
    try {
      if (chosen.at) {
        await workspacesApi.schedule(row.key, chosen.at)
        return workspacesChanged()
      }
      const done = await workspacesApi.merge(row.key, [])
      const waiting = done.forApproval?.length ?? 0
      this._status =
        waiting > 0
          ? `${row.name} published; ${waiting} page${waiting === 1 ? '' : 's'} sent for approval.`
          : `${row.name} published.`
      if (here()?.key === row.key) await this.#leaveClosed()
      workspacesChanged()
    } catch (error) {
      // Something to accept or settle first: its own merge says what.
      this._status = [error.message, ...(error.body?.blockers ?? [])].join(' ')
      showWorkspace(row.key, 'publish')
    }
  }

  #grid() {
    const rows = mergeRows(this.#workspaces)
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
                    title=${`Open ${row.name} to settle them`}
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
              label=${`${PUBLISH_LABEL} ${row.name}`}
              title=${row.merge.why}
              ?disabled=${!row.merge.enabled}
              @click=${() => (row.ready ? this.#publish(row) : this.#mergeFromGrid(row))}
            >${PUBLISH_LABEL}</uui-button>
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
    const { merge, remove } = controlsFor({
      current: view,
      workspaces: this.#workspaces,
      changes: held ?? changes.length,
    })
    return html`<section class="detail"><div class="head">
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
        ${view.goLive ? goLiveTagged(view.goLive) : view.approvedAt ? html`<uui-tag look="secondary" color="positive">${APPROVED_LABEL}</uui-tag>` : nothing}
      </div>
      ${view.release ? html`<div class="in-release">In release ${this._opensReleases ? html`<a href=${releasesHref({ key: view.release.key })}>${view.release.name}</a>` : view.release.name}</div>` : nothing}
      ${view.goLive ? html`<crombolo-workspace-go-live .workspace=${view}></crombolo-workspace-go-live>` : view.approvedAt ? html`<crombolo-approved-workspace .workspace=${view}></crombolo-approved-workspace>` : nothing}
      ${
        view.conflicts === 0 && changes.length > 0
          ? html`<div class="conflict clear" role="status">
              <strong>No conflicts with Main</strong>
              <button type="button" class="link" @click=${() => showWorkspace(view.key, 'changes')}>View all changes</button>
            </div>`
          : nothing
      }
      ${
        view.conflicts > 0 && !view.approvedAt && !view.goLive
          ? html`<div class="conflict" role="status">
              <strong>${view.conflicts} conflict${view.conflicts === 1 ? '' : 's'} with Main</strong>
              ${merge.enabled ? html`<button type="button" class="link" @click=${() => showWorkspace(view.key, 'publish')}>Settle and publish</button>` : nothing}
            </div>`
          : nothing
      }
      ${
        link?.conflicts > 0
          ? html`<div class="conflict" role="status">
              <strong>${link.conflicts} conflict${link.conflicts === 1 ? '' : 's'} with ${link.site.name}</strong>
              ${view.member ? html`<button type="button" class="link" @click=${() => showWorkspace(view.key, 'publish')}>Settle</button>` : nothing}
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
      <div class="field wide">${this.#tabs(view, changes)}</div></section>
      <span slot="footer-info" class="hint" role="status">${this._status || (inIt ? 'This tab is in this workspace.' : '')}</span>
      ${actionButtons(
        {
          kind: 'danger',
          label: 'Delete',
          title: remove.why ?? `Delete ${view.name}`,
          disabled: !remove.enabled,
          onClick: () => this.#delete(view),
        },
        // Story 668: sent for approval where a workflow covers it, and followed once sent.
        view.goLive && !view.approvedAt
          ? undefined
          : view.sent
            ? {
                kind: 'secondary',
                label: VIEW_REQUEST,
                onClick: () => showWorkspace(view.key, 'request'),
              }
            : view.covered
              ? {
                  kind: 'secondary',
                  label: SEND_LABEL,
                  disabled: !view.member || changes.length === 0,
                  onClick: () => showWorkspace(view.key, 'send'),
                }
              : !view.release && {
                  kind: 'secondary',
                  label: 'Publish',
                  title: merge.why ?? 'Publish',
                  disabled: !merge.enabled,
                  onClick: () => showWorkspace(view.key, 'publish'),
                },
        // Story 790: put in a release, or taken out of the one it is in.
        view.mayRelease && {
          kind: 'secondary',
          label: view.release ? RELEASE_WORDS.takeOut : RELEASE_WORDS.addTo,
          onClick: () => this.#release(view),
        },
        // Story 787: approved and waiting, it is merged from here or opened to change.
        view.approvedAt &&
          view.member && {
            kind: 'secondary',
            label: CHANGE_LABEL,
            onClick: () => this.#change(view),
          },
        view.approvedAt &&
          !view.goLive &&
          view.mayPublish && {
            kind: 'primary',
            label: PUBLISH_LABEL,
            onClick: () => this.#publish(view),
          },
        // Story 788: with a time, that is changed or taken off, and one it passed by published.
        ...goLiveButtons(view).map(({ action, label }) => ({
          kind: action === 'publish' ? 'primary' : 'secondary',
          label,
          onClick: () => this.#goLive(action, view),
        })),
        !inIt &&
          view.member && {
            kind: view.approvedAt || view.goLive ? 'secondary' : 'primary',
            label: 'Switch to this workspace',
            onClick: () => this.#enter(view),
          },
      )}`
  }

  /** Story 893: said in place of the values of an item this person may not open. */
  #unseen(item, style = 'hint') {
    return html`<p class=${style}>You may not see "${item.name}".</p>`
  }

  /** Story 730: what the workspace and its copy on another site both changed, to choose which to keep. */
  #linkedConflicts(view, linked, settled) {
    const done = settled.filter((c) => c.site)
    const site = [...linked, ...done][0]?.site
    if (!site) return nothing
    const what = (c) =>
      html`<span><strong>${c.name ?? c.key}</strong>${c.kind === 'file' ? nothing : html` · ${c.words ?? mergeField(c.field)}`}</span>`
    return html`<div class="field wide">
      <h3>Conflicts <span class="hint">changed here and on ${site}: choose which to keep</span></h3>
      ${linked.map(
        (c) =>
          html`<div class="card conflict-card">
            ${what(c)}
            ${
              c.hidden
                ? this.#unseen(c)
                : html`<div class="sides">
              <div class="side">
                <span class="side-label">In this workspace</span>
                <span class="value">${mergeValue(linkedValue(c, c.mine))}</span>
                <uui-button look="primary" label="Keep the workspace's" @click=${() => this.#settle(view, c, 'mine')}>Keep the workspace's</uui-button>
              </div>
              <div class="side">
                <span class="side-label">On ${site}</span>
                <span class="value">${mergeValue(linkedValue(c, c.theirs))}</span>
                <uui-button look="outline" label=${`Keep ${site}'s`} @click=${() => this.#settle(view, c, 'theirs')}>Keep ${site}'s</uui-button>
              </div>
            </div>`
            }
          </div>`,
      )}
      ${done.map(
        (c) =>
          html`<div class="card settled">
            ${what(c)}
            <span class="hint">Settled: ${c.side === 'mine' ? "kept the workspace's" : `kept ${site}'s`}.</span>
          </div>`,
      )}
    </div>`
  }

  /** The merge, or with `readOnly` every change it would make, with nothing to settle or accept. */
  #merging(view, readOnly = false) {
    const { plan, diff, accepted, settled, says, done } = this._merge
    const conflicts = plan.conflicts ?? []
    // Story 730: those with its copy on another site, settled beside those with Main.
    const linked = plan.linked ?? []
    const toSettle = conflicts.length + linked.length
    // Story 769: an address that goes is asked about as it is merged, not ticked.
    const lost = new Set(lostRoutes(diff.routes).map((route) => route.accept))
    const findings = toAccept(plan).filter((f) => !lost.has(f.id))
    const waiting = findings.filter((f) => !accepted.has(f.id)).length
    const blocked = [...(plan.pending ?? [])].filter((p) => p.conflict)
    // Story 462: a staged change waits until this site runs the extension version it names.
    const upgrade = plan.waiting ?? []
    // Story 793: what stops this person, such as a page they may not publish.
    const refusals = plan.refusals ?? []
    const arriving = (plan.pages ?? []).filter((p) => p.arrives).map((p) => p.name)
    const ready =
      refusals.length === 0 &&
      toSettle === 0 &&
      blocked.length === 0 &&
      waiting === 0 &&
      upgrade.length === 0 &&
      !done
    const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
    const left = [
      toSettle > 0 ? `Settle ${count(toSettle, 'conflict')}` : '',
      waiting > 0 ? `accept ${count(waiting, 'thing')} above` : '',
    ].filter(Boolean)
    const pending = plan.pending ?? []
    // Story 645: the actions it changes, apart from its other files.
    const actionRows = changedActionRows(diff.actions)
    const actionPaths = new Set((diff.actions ?? []).map((a) => a.path))
    const otherFiles = (diff.files ?? []).filter((f) => !actionPaths.has(f.path))
    const items = (plan.pages?.length ?? 0) + pending.length + otherFiles.length + actionRows.length
    // Story 457: a staged change is applied whole or rejected whole, never settled here.
    const staged = view.staged === true
    return html`<section class="detail"><div class="merge">
      <button type="button" class="link back" @click=${() => showWorkspace(view.key)}>
        ← ${view.name}
      </button>
      <div class="head">
        <span class="dot" style=${`background:${colourOf(view.key)}`}></span>
        <h2>${readOnly ? `Changes in ${view.name}` : staged ? `Apply ${view.name}` : `Publish ${view.name}`}</h2>
      </div>
      <div class="chips">
        ${plan.pages?.length > 0 ? html`<span class="chip">${count(plan.pages.length, 'page')}</span>` : nothing}
        ${pending.length > 0 ? html`<span class="chip">${count(pending.length, 'move or delete', 'moves or deletes')}</span>` : nothing}
        ${toSettle > 0 ? html`<span class="chip warn">${count(toSettle, 'conflict')}${readOnly ? '' : ' to settle'}</span>` : nothing}
        ${findings.length > 0 && !readOnly ? html`<span class="chip">${count(findings.length, 'thing')} to accept</span>` : nothing}
      </div>
      ${refusals.map((says) => html`<crombolo-callout kind="warning">${says}</crombolo-callout>`)}
      ${
        arriving.length > 0
          ? html`<crombolo-callout kind="warning">${LIVE_WORDS.arrives(arriving)}</crombolo-callout>`
          : nothing
      }
      ${routesSection(diff.routes)}
      ${middlewareSection(diff.middleware)}
      ${
        !readOnly && upgrade.length > 0
          ? html`<div class="field wide">
              <h3>Waiting <span class="hint">for this site to upgrade an extension</span></h3>
              ${upgrade.map((words) => html`<div class="card"><span>${words}</span></div>`)}
            </div>`
          : nothing
      }
      ${
        !readOnly && staged && conflicts.length > 0
          ? html`<div class="field wide">
              <h3>Conflicts <span class="hint">changed here since the change was made</span></h3>
              <p class="hint">
                A staged change is applied whole or rejected whole. Reject it, send it back to where
                it was made, or open it to work in to settle these here.
              </p>
              ${conflicts.map(
                (c) =>
                  html`<div class="card conflict-card">
                    <span><strong>${c.name ?? c.key}</strong> · ${c.words ?? mergeField(c.field)}</span>
                    ${c.lastChange ? html`<span class="hint">Last changed here by ${c.lastChange.name ?? c.lastChange.key}</span>` : nothing}
                    ${
                      c.hidden
                        ? this.#unseen(c)
                        : html`<div class="sides">
                      <div class="side">
                        <span class="side-label">In the change</span>
                        <span class="value">${mergeValue(c.mine)}</span>
                      </div>
                      <div class="side">
                        <span class="side-label">In Main</span>
                        <span class="value">${mergeValue(c.theirs)}</span>
                      </div>
                    </div>`
                    }
                  </div>`,
              )}
            </div>`
          : !readOnly && conflicts.length + settled.filter((c) => !c.site).length > 0
            ? html`<div class="field wide">
              <h3>Conflicts <span class="hint">changed here and in Main: choose which to keep</span></h3>
              ${conflicts.map(
                (c) =>
                  html`<div class="card conflict-card">
                    <span><strong>${c.name ?? c.key}</strong> · ${c.words ?? mergeField(c.field)}</span>
                    ${
                      c.hidden
                        ? this.#unseen(c)
                        : html`<div class="sides">
                      <div class="side">
                        <span class="side-label">In this workspace</span>
                        <span class="value">${mergeValue(c.mine)}</span>
                        <uui-button look="primary" label="Keep the workspace's" @click=${() => this.#settle(view, c, 'mine')}>Keep the workspace's</uui-button>
                      </div>
                      <div class="side">
                        <span class="side-label">In Main</span>
                        <span class="value">${mergeValue(c.theirs)}</span>
                        <uui-button look="outline" label="Keep Main's" @click=${() => this.#settle(view, c, 'theirs')}>Keep Main's</uui-button>
                      </div>
                    </div>`
                    }
                  </div>`,
              )}
              ${settled
                .filter((c) => !c.site)
                .map(
                  (c) =>
                    html`<div class="card settled">
                    <span><strong>${c.name ?? c.key}</strong> · ${c.words ?? mergeField(c.field)}</span>
                    <span class="hint">Settled: ${c.side === 'mine' ? "kept the workspace's" : "kept Main's"}.</span>
                  </div>`,
                )}
            </div>`
            : nothing
      }
      ${!readOnly && !staged ? this.#linkedConflicts(view, linked, settled) : nothing}
      ${
        !readOnly && findings.length > 0
          ? html`<div class="field wide">
              <h3>To accept <span class="hint">tick each to go on</span></h3>
              ${lossRows(findings).map(
                (f, at) =>
                  html`<div class="card accept">
                    <input id=${`accept-${at}`} type="checkbox" .checked=${accepted.has(f.id)} @change=${(event) => this.#accept(f.id, event.currentTarget.checked)} />
                    <span>
                      <label for=${`accept-${at}`}><strong>${f.title}</strong></label>
                      <crombolo-losing-pages .loss=${f} .read=${workspacesApi.losing(view.key)}></crombolo-losing-pages>
                    </span>
                  </div>`,
              )}
            </div>`
          : nothing
      }
      ${
        !readOnly && plan.notes?.length > 0
          ? html`<div class="field wide">
              <h3>To know</h3>
              ${plan.notes.map((note) => html`<div class="card"><span>${note.says}</span></div>`)}
            </div>`
          : nothing
      }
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
      ${
        readOnly
          ? html`${says ? html`<span slot="footer-info" class="hint" role="status">${says}</span>` : nothing}
              ${actionButtons(
                { kind: 'secondary', label: 'Back', onClick: () => showWorkspace(view.key) },
                view.goLive
                  ? undefined
                  : ready
                    ? {
                        kind: 'primary',
                        label: 'Publish',
                        disabled: done,
                        onClick: () => this.#mergeNow(view),
                      }
                    : {
                        kind: 'primary',
                        label: 'Publish…',
                        onClick: () => showWorkspace(view.key, 'publish'),
                      },
              )}`
          : staged
            ? html`<span slot="footer-info" class="hint" role="status">
                  ${says || (ready ? 'Applied, its changes are in Main and the workspace is closed.' : upgrade.length > 0 ? upgrade[0] : 'It cannot be applied as it is.')}
                </span>
                ${actionButtons(
                  { kind: 'danger', label: 'Reject', onClick: () => this.#reject(view) },
                  ...(conflicts.length > 0 || (plan.files?.conflicts?.length ?? 0) > 0
                    ? [
                        {
                          kind: 'secondary',
                          label: 'Reject and send back',
                          onClick: () => this.#sendBack(view),
                        },
                      ]
                    : []),
                  {
                    kind: 'secondary',
                    label: 'Open to work in',
                    onClick: () => this.#workIn(view),
                  },
                  {
                    kind: 'primary',
                    label: 'Apply',
                    disabled: !ready,
                    onClick: () => this.#mergeNow(view),
                  },
                )}`
            : html`<span slot="footer-info" class="hint" role="status">
                ${says || (left.length > 0 ? `${left.join(' and ')} first.` : 'Once published, the workspace is closed and its changes are live.')}
              </span>
              ${actionButtons(
                { kind: 'secondary', label: 'Cancel', onClick: () => showWorkspace(view.key) },
                {
                  kind: 'primary',
                  label: 'Publish',
                  disabled: !ready,
                  onClick: () => this.#mergeNow(view),
                },
              )}`
      }`
  }

  render() {
    if (!this._ready || !this.#mine.enabled) return nothing
    const change = chosenView() === 'published' ? chosenChange() : undefined
    if (change) return html`<umb-body-layout>${this.#merged(change)}</umb-body-layout>`
    const view = this.#view()
    // Story 668: sending it for approval, and its request, are views of their own.
    const asked = view ? chosenView() : undefined
    // Story 787: one approved is merged as it was approved, with nothing to settle.
    const followed = asked === 'request' || (asked === 'publish' && view.approvedAt && !view.goLive)
    if (asked === 'send' || followed)
      return html`<crombolo-workspace-request .workspace=${view} mode=${followed ? 'request' : 'send'}></crombolo-workspace-request>`
    const shown = view && this._merge?.key === view.key ? chosenView() : undefined
    // Story 788: one with a time is read only: its own screen says what can be done.
    const merging = (shown === 'publish' && !view.goLive) || shown === 'changes'
    return html`<umb-body-layout>
      ${merging ? this.#merging(view, shown === 'changes') : view ? this.#workspace(view) : this.#shared()}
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
    .merged-rows details {
      border-bottom: 1px solid var(--uui-color-divider, var(--uui-color-border));
    }
    .merged-rows summary {
      display: flex;
      gap: var(--uui-size-space-5);
      padding: var(--uui-size-space-3) 0;
      cursor: pointer;
    }
    .merged-rows summary span {
      margin-left: auto;
      color: var(--uui-color-text-alt);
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
    .merged-badge {
      display: inline-flex;
      align-items: center;
      gap: var(--uui-size-space-1);
      padding: 2px var(--uui-size-space-3);
      border-radius: 12px;
      background: color-mix(in srgb, var(--uui-color-positive) 14%, var(--uui-color-surface));
      color: var(--uui-color-positive-emphasis, var(--uui-color-positive));
      font-size: var(--uui-type-small-size);
      font-weight: 700;
    }
    .merged-badge.undone {
      background: var(--crombolo-terracotta-tint, var(--uui-color-surface-alt));
      color: var(--uui-color-text);
    }
    .merged-list {
      margin: 0;
      padding: 0;
      list-style: none;
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius);
      background: var(--uui-color-surface);
    }
    .merged-list li {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-4);
      padding: var(--uui-size-space-3) var(--uui-size-space-4);
    }
    .merged-list li + li {
      border-top: 1px solid var(--uui-color-border);
    }
    .merged-list .what {
      flex: 1;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .in-release a {
      color: var(--uui-color-interactive-emphasis);
      font-weight: 700;
    }
    .merged-list a {
      color: var(--uui-color-interactive);
      font-size: var(--uui-type-small-size);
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
    .conflict-card {
      border-color: var(--crombolo-terracotta-light, var(--uui-color-border));
    }
    .sides {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: var(--uui-size-space-4);
    }
    .side {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: var(--uui-size-space-3);
      padding: var(--uui-size-space-4);
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius);
    }
    .side-label {
      color: var(--uui-color-text-alt);
      font-size: var(--uui-type-small-size);
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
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
    .accept {
      flex-direction: row;
      align-items: flex-start;
      font-weight: 400;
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
