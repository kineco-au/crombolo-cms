/**
 * The Workflows card in Settings (stories 028, 674, 687, 693): the list of workflows, the
 * switch for them all and for each, and a workflow's own page. The page has the name and its
 * alias in the header and its tabs: Details (what it covers), Stages (drawn on a canvas from
 * Sent to Merged, the selected stage beside it), Settings, and for administrators In progress
 * (the workspaces in it); Delete and Save are in the footer. Saving writes
 * `components/workflows/<alias>.ts`; before it does, the requests in flight that the change
 * affects are named.
 *
 * An arrow that would close a loop is refused as it is drawn. The server holds
 * the file to the same rules on save, so this only spares a round trip.
 */
// For its side effect: registers `umb-input-document`, which the shell loads lazily.
import './alias-input.js'
import { kebabAlias } from './alias-model.js'
import { ask } from './ask.js'
import '@umbraco-cms/backoffice/components'
import '@umbraco-cms/backoffice/document'
import { css, html, nothing, unsafeCSS } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { UMB_NOTIFICATION_CONTEXT } from '@umbraco-cms/backoffice/notification'
import { approvalsChanged } from './approvals-active.js'
import { choiceButtonStyles, choiceButtons } from './choice-buttons.js'
import { workflowsReadOnlyWords } from './definition-tree-model.js'
import { actionButtons } from './dialog-actions.js'
import { sourceLanguage } from './type-tabs.js'
import {
  deleteWorkflow,
  listWorkflows,
  previewDelete,
  previewWorkflow,
  saveWorkflow,
  saveWorkflowSource,
  turnWorkflows,
  workflowSource,
  workflowsSwitch,
  workflowWorkspaces,
} from './workflow-client.js'
import { coversOf, KINDS, kindsWith } from './workflow-covers-model.js'
import './type-file-editor.js'
import {
  ancestors,
  BOX,
  drawGraph,
  GRAPH_STYLES,
  layout,
  missingGroups,
  wouldLoop,
} from './workflow-graph.js'
import {
  filterPills,
  inFilter,
  mayOpen,
  shownDay,
  stageWords,
  stateColor,
  stateWords,
} from './workflow-workspaces-model.js'
import {
  mayTurnAll,
  turnOffBody,
  turnOffReady,
  turnOffWords,
  waitingLine,
} from './workflows-switch-model.js'
import { switchWorkspace } from './workspace-choosing.js'
import './callout.js'

const SELF = {
  refused: 'Someone else must approve it',
  allowed: 'They may approve it like anyone in the group',
  automatic: 'Their approval counts automatically where they are in the group',
}
const COMMENTS = {
  optional: 'Optional',
  'on-send-back': 'Required when sending back',
  always: 'Required with every decision',
}
const ON_CHANGE = {
  keep: 'They finish under the version they started with',
  restart: 'They start again under the new version',
  withdraw: 'They are withdrawn, and sent again',
}

const blank = () => ({
  alias: 'newWorkflow',
  name: 'New workflow',
  appliesTo: { branches: [], contentTypes: [] },
  publishersMaySkip: false,
  onEdit: 'withdraw',
  selfApproval: 'refused',
  comments: 'optional',
  unpublish: false,
  onChange: 'keep',
  stages: [
    {
      alias: 'review',
      name: 'Review',
      approvers: [],
      required: 'one',
      next: [],
      sendBack: 'editor',
      position: { x: 0, y: 0 },
    },
  ],
})

const select = (label, value, options, onChange, disabled) => html`<uui-select
  label=${label}
  ?disabled=${disabled}
  .options=${Object.entries(options).map(([key, name]) => ({ name, value: key, selected: key === value }))}
  @change=${(e) => onChange(e.target.value)}
></uui-select>`

/**
 * A problem with a workflow in words that name its stage, rather than the file's path
 * (`stage[0].approvers`). Pure.
 */
export function describeProblem(problem, workflow) {
  const at = /^stage\[(\d+)\]\.(\w+)$/.exec(problem.path ?? '')
  const stage = at ? workflow?.stages?.[Number(at[1])] : undefined
  if (!at || !stage) {
    if (problem.path === 'stage') return 'Add at least one stage.'
    const said = problem.message ?? ''
    return said ? `${said[0].toUpperCase()}${said.slice(1)}${/[.!?]$/.test(said) ? '' : '.'}` : ''
  }
  const name = stage.name || stage.alias
  switch (at[2]) {
    case 'approvers':
      return `${name} needs at least one group to approve it.`
    case 'alias':
      return `Two stages have the alias "${stage.alias}": give one of them another.`
    case 'next': {
      const gone = /"([^"]+)"/.exec(problem.message ?? '')?.[1]
      return `${name} leads to ${gone ? `"${gone}", ` : 'a stage '}which isn't a stage any more.`
    }
    case 'required':
      return `${name}: at least one person must approve it.`
    default:
      return `${name}: ${problem.message}`
  }
}

/** Which stage and field a problem is about, or undefined. Pure. */
export const problemAt = (problem) => {
  const at = /^stage\[(\d+)\]\.(\w+)$/.exec(problem.path ?? '')
  return at ? { index: Number(at[1]), field: at[2] } : undefined
}

/** What the browser can see is wrong before asking the server. Pure. */
export function localProblems(workflow) {
  return (workflow?.stages ?? []).flatMap((stage, i) =>
    (stage.approvers ?? []).length === 0
      ? [{ path: `stage[${i}].approvers`, message: 'a stage needs an approver group' }]
      : [],
  )
}

/** A labelled field, as every backoffice editor lays one out. */
const property = (
  label,
  editor,
  orientation = 'vertical',
  { mandatory = false, invalid = false, description } = {},
) => html`<umb-property-layout
  orientation=${orientation}
  label=${label}
  description=${description ?? ''}
  ?mandatory=${mandatory}
  ?invalid=${invalid}
><div slot="editor">${editor}</div></umb-property-layout>`

export default class CromboloWorkflowDesignerElement extends UmbLitElement {
  static properties = {
    _list: { state: true },
    _editing: { state: true },
    _originalAlias: { state: true },
    _selected: { state: true },
    _connecting: { state: true },
    _problems: { state: true },
    _affected: { state: true },
    _message: { state: true },
    _said: { state: true },
    _tab: { state: true },
    _source: { state: true },
    _code: { state: true },
    _sourceProblem: { state: true },
    _turningOff: { state: true },
    _busy: { state: true },
    _spaces: { state: true },
    _spaceFilter: { state: true },
  }

  #drag
  #notifications
  /** The folder a new workflow goes in, from the tree's link. */
  #folder
  #query

  #follow = () => {
    if (!this._list || location.search === this.#query) return
    this.#query = location.search
    const asked = new URLSearchParams(location.search)
    const named = this._list.items.find((w) => w.alias === asked.get('workflow'))
    this._turningOff = undefined
    if (named) {
      this.#edit(named)
      if (asked.get('tab') === 'in-progress' && this.#seesWorkspaces(named)) this.#openInProgress()
    } else if (asked.has('new')) {
      this.#edit(blank())
      this._originalAlias = undefined
      // New: its alias, and its stages', follow their names until saved or written by hand.
      this.#freshWorkflow = true
      for (const stage of this._editing.stages) this.#fresh.add(stage)
      this.#folder = asked.get('new') || undefined
    } else this._editing = undefined
  }

  constructor() {
    super()
    this.consumeContext(UMB_NOTIFICATION_CONTEXT, (context) => {
      this.#notifications = context
    })
  }

  connectedCallback() {
    super.connectedCallback()
    this.#load()
    window.addEventListener('changestate', this.#follow)
    window.addEventListener('popstate', this.#follow)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    window.removeEventListener('changestate', this.#follow)
    window.removeEventListener('popstate', this.#follow)
  }

  async #load() {
    const result = await listWorkflows()
    if (!result.ok) {
      this._message = result.message
      return
    }
    this._list = result
    this.#follow()
  }

  /**
   * What is new and not saved yet, whose alias follows its name until it is
   * written by hand. Stages by the object, which an edit keeps; the workflow by
   * a flag, since every edit copies it.
   */
  #fresh = new WeakSet()
  #own = new WeakSet()
  #freshWorkflow = false

  #followsStage(stage) {
    return this.#fresh.has(stage) && !this.#own.has(stage)
  }

  /** A stage alias made from its name, unlike every other stage's. */
  #stageAliasFor(stage, name) {
    const base = kebabAlias(name) || 'stage'
    let alias = base
    for (let n = 2; this._editing.stages.some((s) => s !== stage && s.alias === alias); n++)
      alias = `${base}-${n}`
    return alias
  }

  #edit(workflow) {
    this.#freshWorkflow = false
    this.#fresh = new WeakSet()
    this.#own = new WeakSet()
    this.#folder = undefined
    const { inProgress: _count, ...copy } = structuredClone(workflow)
    // Every stage gets the place the canvas would draw it, so dragging starts from there.
    const positions = layout(copy.stages)
    for (const stage of copy.stages) stage.position = stage.position ?? positions.get(stage.alias)
    this._editing = copy
    this._originalAlias = workflow.alias
    this._selected = copy.stages[0]?.alias
    this._problems = undefined
    this._affected = undefined
    this._message = undefined
    this._tab = 'details'
    this._source = undefined
    this._code = undefined
    this._sourceProblem = undefined
    this._spaces = undefined
    this._spaceFilter = 'all'
  }

  /** Story 693: an administrator, for whom the list counts each workflow's workspaces. */
  #seesWorkspaces(workflow) {
    return typeof workflow?.inProgress === 'number'
  }

  /** Story 693: the workspaces in progress under it, read as its tab opens. */
  async #openInProgress() {
    this._tab = 'in-progress'
    const read = await workflowWorkspaces(this._originalAlias)
    if (!read.ok) {
      this._message = read.message
      return
    }
    this._spaces = read.items
  }

  /** Story 693: the workspace opened in this tab, read only, as an approver looks round it. */
  async #openWorkspace(row) {
    this._message = undefined
    try {
      await switchWorkspace(row.key, { reopen: false })
      const base = (document.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(
        /\/$/,
        '',
      )
      history.pushState(null, '', `${base}/section/content`)
    } catch (error) {
      this._message = error.message
    }
  }

  /** The workflow's file, read when its Source tab first opens. */
  async #openSource() {
    this._tab = 'source'
    if (this._source || !this._originalAlias) return
    const read = await workflowSource(this._originalAlias)
    if (!read.ok) {
      this._message = read.message
      return
    }
    this._source = read
    this._code = read.source.content
  }

  async #saveSource() {
    this._sourceProblem = undefined
    const saved = await saveWorkflowSource(this._originalAlias, this._code)
    if (!saved.ok) {
      this._sourceProblem = { at: 'source', message: saved.message, line: saved.line }
      return
    }
    this.#notifications?.peek('positive', { data: { message: 'Workflow saved' } })
    approvalsChanged()
    window.dispatchEvent(new Event('crombolo:definitions-changed'))
    const alias = this._originalAlias
    await this.#load()
    const again = this._list?.items.find((w) => w.alias === alias)
    if (again) {
      this.#edit(again)
      await this.#openSource()
    }
  }

  #touch() {
    this._editing = { ...this._editing }
    this._affected = undefined
    // A stage given an approver group is no longer a problem; the rest wait for a save.
    if (this._problems) {
      const left = this._problems.filter((p) => {
        const at = problemAt(p)
        return !(at?.field === 'approvers' && this._editing.stages[at.index]?.approvers?.length)
      })
      this._problems = left.length > 0 ? left : undefined
    }
  }

  #stage(alias) {
    return this._editing.stages.find((s) => s.alias === alias)
  }

  #addStage() {
    let n = this._editing.stages.length + 1
    while (this.#stage(`stage-${n}`)) n++
    const xs = this._editing.stages.map((s) => s.position?.x ?? 0)
    const stage = {
      alias: `stage-${n}`,
      name: `Stage ${n}`,
      approvers: [],
      required: 'one',
      next: [],
      sendBack: 'editor',
      position: { x: Math.max(0, ...xs) + BOX.width + 80, y: 0 },
    }
    this.#fresh.add(stage)
    this._editing.stages.push(stage)
    this._selected = `stage-${n}`
    this.#touch()
  }

  #removeStage(alias) {
    this._editing.stages = this._editing.stages
      .filter((s) => s.alias !== alias)
      .map((s) => ({
        ...s,
        next: s.next.filter((n) => n !== alias),
        sendBack: s.sendBack === alias ? 'editor' : s.sendBack,
      }))
    this._selected = this._editing.stages[0]?.alias
    this.#touch()
  }

  #renameStage(stage, alias) {
    const clean = alias.trim().replace(/[^A-Za-z0-9_-]/g, '-')
    if (!clean || this.#stage(clean)) return
    for (const other of this._editing.stages) {
      other.next = other.next.map((n) => (n === stage.alias ? clean : n))
      if (other.sendBack === stage.alias) other.sendBack = clean
    }
    stage.alias = clean
    this._selected = clean
    this.#touch()
  }

  #onStage(alias) {
    if (this.#drag?.moved) return
    if (!this._connecting) {
      this._selected = alias
      return
    }
    if (this._connecting === true) {
      this._connecting = alias
      return
    }
    const from = this._connecting
    this._connecting = undefined
    if (wouldLoop(this._editing.stages, from, alias)) {
      this._message = `An arrow from ${from} to ${alias} would make the stages loop, so it was not drawn.`
      return
    }
    const source = this.#stage(from)
    if (!source.next.includes(alias)) source.next = [...source.next, alias]
    this._message = undefined
    this.#touch()
  }

  #onArrow(from, to) {
    const source = this.#stage(from)
    source.next = source.next.filter((n) => n !== to)
    const target = this.#stage(to)
    if (
      target &&
      !ancestors(this._editing.stages, to).has(target.sendBack) &&
      target.sendBack !== 'editor'
    )
      target.sendBack = 'editor'
    this.#touch()
  }

  /** Enter or Space chooses a stage, or connects it; the arrow keys move it (Shift: further). */
  #stageKey(alias, event, editable) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      const connecting = this._connecting
      const nameOf = (a) => this.#stage(a)?.name || a
      this.#onStage(alias)
      if (connecting === true) this._said = `Drawing from ${nameOf(alias)}`
      else if (connecting)
        this._said = this._message ?? `Arrow drawn from ${nameOf(connecting)} to ${nameOf(alias)}`
      return
    }
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
      event.key
    ]
    if (!step || !editable || this._connecting) return
    event.preventDefault()
    const stage = this.#stage(alias)
    const by = event.shiftKey ? 50 : 10
    const from = stage.position ?? layout(this._editing.stages).get(alias) ?? { x: 0, y: 0 }
    stage.position = {
      x: Math.max(0, from.x + step[0] * by),
      y: Math.max(0, from.y + step[1] * by),
    }
    this._said = `${stage.name || alias} moved`
    this.#touch()
  }

  #pointerDown(alias, event) {
    if (this._connecting) return
    const stage = this.#stage(alias)
    this.#drag = {
      alias,
      startX: event.clientX,
      startY: event.clientY,
      from: { ...stage.position },
      moved: false,
    }
  }

  #pointerMove(event) {
    if (!this.#drag) return
    const stage = this.#stage(this.#drag.alias)
    const dx = event.clientX - this.#drag.startX
    const dy = event.clientY - this.#drag.startY
    if (Math.abs(dx) + Math.abs(dy) > 3) this.#drag.moved = true
    stage.position = {
      x: Math.max(0, Math.round(this.#drag.from.x + dx)),
      y: Math.max(0, Math.round(this.#drag.from.y + dy)),
    }
    this._editing = { ...this._editing }
  }

  #pointerUp() {
    const drag = this.#drag
    // The click that follows a drag selects nothing.
    setTimeout(() => {
      if (this.#drag === drag) this.#drag = undefined
    })
  }

  /** Shows what's wrong, opening the first stage it names. */
  #show(problems) {
    this._problems = problems
    const first = problems.map(problemAt).find(Boolean)
    const stage = first && this._editing.stages[first.index]
    if (stage) {
      this._tab = 'stages'
      this._selected = stage.alias
    }
  }

  async #save(confirmed = false) {
    this._problems = undefined
    const local = localProblems(this._editing)
    if (local.length > 0) {
      this.#show(local)
      return
    }
    if (!confirmed) {
      const preview = await previewWorkflow(
        this._originalAlias ?? this._editing.alias,
        this._editing,
      )
      if (!preview.ok) {
        this.#show(preview.problems ?? [{ message: preview.message }])
        return
      }
      if (preview.affected.length > 0) {
        this._affected = preview.affected
        return
      }
    }
    const saved = await saveWorkflow(
      this._originalAlias ?? this._editing.alias,
      this._editing,
      this.#folder,
    )
    if (!saved.ok) {
      this.#show(saved.problems ?? [{ message: saved.message }])
      return
    }
    this._affected = undefined
    // The green toast every workspace shows on a save.
    this.#notifications?.peek('positive', { data: { message: 'Workflow saved' } })
    const fresh = !this._originalAlias
    this._originalAlias = this._editing.alias
    // Saved, its aliases are what requests and files name: no longer following names.
    this.#freshWorkflow = false
    this.#fresh = new WeakSet()
    this.#folder = undefined
    approvalsChanged()
    window.dispatchEvent(new Event('crombolo:definitions-changed'))
    // A new one is at its own address once saved, as a page type is.
    if (fresh)
      history.replaceState(
        null,
        '',
        `${location.pathname}?workflow=${encodeURIComponent(this._editing.alias)}`,
      )
    this.#query = location.search
    await this.#load()
  }

  /** A new workflow, on a page of its own. */
  #create() {
    history.pushState(null, '', `${location.pathname}?new=`)
    this.#follow()
  }

  /** A workflow's own page; story 693: at its In progress tab. */
  #open(workflow, tab) {
    history.pushState(
      null,
      '',
      `${location.pathname}?workflow=${encodeURIComponent(workflow.alias)}${tab ? `&tab=${tab}` : ''}`,
    )
    this.#follow()
  }

  /** Back to the list. */
  #leave() {
    this._editing = undefined
    this._message = undefined
    this._problems = undefined
    if (location.search) history.pushState(null, '', location.pathname)
    this.#query = location.search
  }

  /** From the list or the page: the workflow by its name and the alias its file has. */
  async #delete(name, alias) {
    const preview = await previewDelete(alias)
    const waiting = preview.ok ? preview.affected : []
    const sure = await ask(this, {
      headline: `Delete the workflow "${name}"?`,
      content: html`<p>Pages it covers will publish without approval.</p>
        ${
          waiting.length > 0
            ? html`<p>The requests for these pages, waiting for approval, are withdrawn:</p>
                <ul>${waiting.map((a) => html`<li>${a.page}</li>`)}</ul>`
            : nothing
        }`,
      confirmLabel: 'Delete',
    })
    if (!sure) return
    // Story 674: what it withdraws was shown above, so it is accepted.
    const result = await deleteWorkflow(alias, ['workflow-requests-withdrawn'])
    if (!result.ok) {
      this._message = result.message
      return
    }
    approvalsChanged()
    window.dispatchEvent(new Event('crombolo:definitions-changed'))
    this.#leave()
    await this.#load()
  }

  /**
   * Story 687: a switch turned. On, at once; off, the workspaces waiting on it are listed to
   * be decided first, unless there are none and nothing else is asked.
   */
  async #turn(event, workflow) {
    const on = event.target.checked
    // The switch shows what is so, not what was asked, until it is done.
    event.target.checked = !on
    this._message = undefined
    if (on) {
      this._busy = true
      const done = await turnWorkflows(workflow?.alias, { on: true })
      this._busy = false
      if (!done.ok) this._message = done.message
      approvalsChanged()
      await this.#load()
      return
    }
    const asked = await workflowsSwitch(workflow?.alias)
    if (!asked.ok) {
      this._message = asked.message
      return
    }
    if (workflow && asked.waiting.length === 0) {
      await this.#turnOff({ alias: workflow.alias, waiting: [], picks: {} })
      return
    }
    this._turningOff = {
      ...(workflow ? { alias: workflow.alias, name: workflow.name } : {}),
      waiting: asked.waiting,
      picks: {},
      configuration: '',
    }
  }

  async #turnOff(view) {
    const all = !view.alias
    this._busy = true
    const done = await turnWorkflows(view.alias, turnOffBody({ ...view, all }))
    this._busy = false
    if (!done.ok) {
      this._message = [done.message, ...(done.items ?? [])].join(' ')
      return
    }
    this._turningOff = undefined
    approvalsChanged()
    await this.#load()
  }

  render() {
    if (this._message && !this._list)
      return html`<div class="list"><uui-box>${this._message}</uui-box></div>`
    if (!this._list)
      return html`<div class="list"><uui-box><uui-loader></uui-loader></uui-box></div>`
    if (this._turningOff) return this.#renderTurningOff()
    if (!this._editing) return this.#renderList()
    return this.#renderPage()
  }

  #readOnly() {
    const words = workflowsReadOnlyWords(this._list.readOnlyBecause)
    return words ? html`<p role="status">${words}</p>` : nothing
  }

  #renderList() {
    const { items, editable } = this._list
    const state = this._list.switch ?? { on: true, fixed: null, mayTurn: false }
    const seesWorkspaces = items.some((w) => this.#seesWorkspaces(w))
    return html`<div class="list">
      <div class="toolbar">
        ${
          editable
            ? html`<uui-button look="outline" label="Create workflow" @click=${() => this.#create()}></uui-button>`
            : html`<span></span>`
        }
        ${
          state.mayTurn || state.fixed !== null
            ? html`<uui-toggle
                label=${state.on ? 'On' : 'Off'}
                ?disabled=${!mayTurnAll(state) || this._busy}
                .checked=${state.on}
                @change=${(e) => this.#turn(e)}
              ></uui-toggle>`
            : nothing
        }
      </div>
      ${this._message ? html`<crombolo-callout kind="warning"><p>${this._message}</p></crombolo-callout>` : nothing}
      ${state.on ? nothing : html`<p class="off" role="status">Workflows are off.</p>`}
      <uui-box>
      ${this.#readOnly()}
      ${
        items.length === 0
          ? html`<p>No workflows yet</p>`
          : html`<uui-table>
              <uui-table-head>
                <uui-table-head-cell>Workflow</uui-table-head-cell>
                <uui-table-head-cell>Covers</uui-table-head-cell>
                <uui-table-head-cell>Stages</uui-table-head-cell>
                ${seesWorkspaces ? html`<uui-table-head-cell>In progress</uui-table-head-cell>` : nothing}
                <uui-table-head-cell>On</uui-table-head-cell>
                <uui-table-head-cell class="actions"></uui-table-head-cell>
              </uui-table-head>
              ${items.map(
                (w) => html`<uui-table-row>
                  <uui-table-cell>${w.name}</uui-table-cell>
                  <uui-table-cell>${coversOf(w.appliesTo)}</uui-table-cell>
                  <uui-table-cell>${w.stages.length}</uui-table-cell>
                  ${
                    seesWorkspaces
                      ? html`<uui-table-cell>
                          <a
                            href=${`${location.pathname}?workflow=${encodeURIComponent(w.alias)}&tab=in-progress`}
                            aria-label=${`In progress: ${w.inProgress ?? 0}`}
                            @click=${(e) => {
                              e.preventDefault()
                              this.#open(w, 'in-progress')
                            }}
                          >${w.inProgress ?? 0}</a>
                        </uui-table-cell>`
                      : nothing
                  }
                  <uui-table-cell>
                    <uui-toggle
                      label=${w.name}
                      ?disabled=${!editable || this._busy}
                      .checked=${w.enabled !== false}
                      @change=${(e) => this.#turn(e, w)}
                    ><span class="hidden">${w.name}</span></uui-toggle>
                  </uui-table-cell>
                  <uui-table-cell class="actions">
                    <uui-button look="secondary" label=${editable ? 'Edit' : 'View'} @click=${() => this.#open(w)}></uui-button>
                    ${
                      editable
                        ? html`<uui-button look="secondary" color="danger" label="Delete" @click=${() => this.#delete(w.name, w.alias)}></uui-button>`
                        : nothing
                    }
                  </uui-table-cell>
                </uui-table-row>`,
              )}
            </uui-table>`
      }
      </uui-box>
    </div>`
  }

  /** Story 687: turning off, each waiting workspace accepted or rejected (artboards 24, 25). */
  #renderTurningOff() {
    const view = this._turningOff
    const all = !view.alias
    const words = turnOffWords(view.name)
    const ready = turnOffReady({ ...view, all })
    const set = (change) => {
      this._turningOff = { ...this._turningOff, ...change }
    }
    return html`<umb-body-layout headline=${words.headline}>
      <div class="decide">
        ${this._message ? html`<crombolo-callout kind="warning"><p>${this._message}</p></crombolo-callout>` : nothing}
        ${
          view.waiting.length > 0
            ? html`<uui-box headline="Waiting for approval">
                ${view.waiting.map(
                  (row) => html`<div class="waiting">
                    <div class="who">
                      <strong>${row.name}</strong>
                      <span>${waitingLine(row)}</span>
                    </div>
                    ${choiceButtons({
                      name: `decide-${row.key}`,
                      label: row.name,
                      value: view.picks[row.key],
                      options: [
                        { value: 'accept', label: 'Accept' },
                        { value: 'reject', label: 'Reject' },
                      ],
                      onPick: (pick) => set({ picks: { ...view.picks, [row.key]: pick } }),
                    })}
                  </div>`,
                )}
              </uui-box>`
            : nothing
        }
        ${
          all
            ? html`<uui-box headline="Workflow configuration">
                <uui-radio-group
                  .value=${view.configuration}
                  @change=${(e) => set({ configuration: e.target.value })}>
                  <uui-radio value="keep" label="Keep it"></uui-radio>
                  <uui-radio value="remove" label="Remove it"></uui-radio>
                </uui-radio-group>
              </uui-box>`
            : nothing
        }
      </div>
      ${actionButtons(
        {
          kind: 'secondary',
          label: 'Cancel',
          onClick: () => {
            this._turningOff = undefined
            this._message = undefined
          },
        },
        {
          kind: 'danger',
          label: words.action,
          disabled: !ready || this._busy,
          onClick: () => this.#turnOff(view),
        },
      )}
    </umb-body-layout>`
  }

  /** A workflow's own page (artboards 27–29). */
  #renderPage() {
    const w = this._editing
    const editable = this._list.editable
    const tab = (id, label, icon) => html`<uui-tab
      label=${label}
      ?active=${this._tab === id}
      @click=${() => {
        if (id === 'source') this.#openSource()
        else if (id === 'in-progress') this.#openInProgress()
        else this._tab = id
      }}
    ><umb-icon slot="icon" name=${icon}></umb-icon>${label}</uui-tab>`
    return html`<umb-body-layout>
      <div slot="header" class="header">
        <uui-button compact label="Back" @click=${() => this.#leave()}>
          <uui-icon name="icon-arrow-left"></uui-icon>
        </uui-button>
        <umb-input-with-alias
          class="name"
          label="Name"
          .value=${w.name}
          .alias=${w.alias}
          ?auto-generate-alias=${this.#freshWorkflow}
          ?readonly=${!editable}
          ?alias-readonly=${!editable}
          .autocomplete=${'off'}
          required
          @change=${(e) => {
            w.name = e.target.value ?? ''
            w.alias = e.target.alias ?? ''
            this.#touch()
          }}
        ></umb-input-with-alias>
      </div>
      <uui-tab-group slot="navigation">
        ${tab('details', 'Details', 'icon-document')}
        ${tab('stages', 'Stages', 'icon-mindmap')}
        ${tab('settings', 'Settings', 'icon-settings')}
        ${
          this._originalAlias &&
          this.#seesWorkspaces(this._list.items.find((i) => i.alias === this._originalAlias))
            ? tab('in-progress', 'In progress', 'icon-users')
            : nothing
        }
        ${this._originalAlias ? tab('source', 'Source', 'icon-code') : nothing}
      </uui-tab-group>
      <div class="page">
      ${
        workflowsReadOnlyWords(this._list.readOnlyBecause)
          ? html`<crombolo-callout class="notice" kind="warning">${this.#readOnly()}</crombolo-callout>`
          : nothing
      }
      ${this._message ? html`<crombolo-callout class="notice" kind="warning"><p>${this._message}</p></crombolo-callout>` : nothing}
      ${
        this._problems
          ? html`<crombolo-callout class="notice" headline="Not saved"><ul>${this._problems.map((p) => html`<li>${describeProblem(p, this._editing)}</li>`)}</ul></crombolo-callout>`
          : nothing
      }
      ${
        this._affected
          ? html`<uui-box class="notice affected" headline="Pages waiting for approval">
                <p>Saving changes the rules for ${this._affected.length} page(s) waiting for approval:</p>
                <ul>${this._affected.map((a) => html`<li>${a.page}: ${ON_CHANGE[a.outcome]}</li>`)}</ul>
                <uui-button look="primary" label="Save anyway" @click=${() => this.#save(true)}>Save anyway</uui-button>
              </uui-box>`
          : nothing
      }
      ${
        this._tab === 'source'
          ? this.#renderSource()
          : this._tab === 'in-progress'
            ? this.#renderInProgress()
            : this._tab === 'stages'
              ? this.#renderStages(w, editable)
              : this._tab === 'settings'
                ? this.#renderSettings(w, editable)
                : this.#renderDetails(w, editable)
      }
      </div>
      <span slot="footer-info" class="footer-info">${
        this._problems
          ? html`<span class="not-saved">Not saved: ${this._problems.length} problem(s), listed above</span>`
          : html`Workflows / ${w.name || 'Workflow'}`
      }</span>
      ${actionButtons(
        editable &&
          this._originalAlias && {
            kind: 'danger',
            label: 'Delete',
            onClick: () => this.#delete(w.name, this._originalAlias),
          },
        editable &&
          (this._tab !== 'source' || this._source?.editable) && {
            kind: 'primary',
            label: 'Save',
            onClick: () => (this._tab === 'source' ? this.#saveSource() : this.#save()),
          },
      )}
    </umb-body-layout>`
  }

  /** Story 693: the workspaces in it, filtered by where each stands (artboard 30). */
  #renderInProgress() {
    if (!this._spaces) return html`<uui-loader></uui-loader>`
    const rows = inFilter(this._spaces, this._spaceFilter)
    return html`<uui-box>
      <div class="filters" role="group" aria-label="Show">
        ${filterPills(this._spaces, this._spaceFilter).map(
          (f) => html`<uui-button
            look=${f.on ? 'primary' : 'outline'}
            compact
            label=${f.label}
            aria-pressed=${f.on ? 'true' : 'false'}
            @click=${() => {
              this._spaceFilter = f.id
            }}
          ></uui-button>`,
        )}
      </div>
      <uui-table aria-label="In progress">
        <uui-table-head>
          <uui-table-head-cell>Workspace</uui-table-head-cell>
          <uui-table-head-cell>Sent by</uui-table-head-cell>
          <uui-table-head-cell>Stage</uui-table-head-cell>
          <uui-table-head-cell>State</uui-table-head-cell>
          <uui-table-head-cell>Sent</uui-table-head-cell>
          <uui-table-head-cell class="actions"></uui-table-head-cell>
        </uui-table-head>
        ${rows.map(
          (row) => html`<uui-table-row>
            <uui-table-cell><strong>${row.name}</strong></uui-table-cell>
            <uui-table-cell>${row.sentBy}</uui-table-cell>
            <uui-table-cell>${stageWords(row)}</uui-table-cell>
            <uui-table-cell><uui-tag look="secondary" color=${stateColor(row)}>${stateWords(row)}</uui-tag></uui-table-cell>
            <uui-table-cell class="sent">${shownDay(row.sentAt)}</uui-table-cell>
            <uui-table-cell class="actions">${
              mayOpen(row)
                ? html`<uui-button look="secondary" label="Open" @click=${() => this.#openWorkspace(row)}></uui-button>`
                : nothing
            }</uui-table-cell>
          </uui-table-row>`,
        )}
      </uui-table>
    </uui-box>`
  }

  #renderSource() {
    if (!this._source) return html`<uui-loader></uui-loader>`
    return html`<crombolo-type-file-editor
      label="Source"
      .language=${sourceLanguage(this._source.source)}
      .code=${this._code}
      ?readonly=${!this._source.editable}
      .problem=${this._sourceProblem}
      @crombolo-edit=${(event) => {
        this._code = event.detail
      }}></crombolo-type-file-editor>`
  }

  /** Details: what it covers, side by side (artboard 27). */
  #renderDetails(w, editable) {
    return html`<uui-box headline="Covers">
      <div class="covers">
        ${property(
          'Pages under',
          html`<umb-input-document
            ?readonly=${!editable}
            .selection=${w.appliesTo.branches}
            @change=${(e) => {
              w.appliesTo.branches = [...(e.target.selection ?? [])]
              this.#touch()
            }}
          ></umb-input-document>`,
        )}
        ${property(
          'Pages of type',
          html`<div class="checks">${this._list.contentTypes.map(
            (t) =>
              html`<uui-checkbox label=${t.name} ?disabled=${!editable} ?checked=${w.appliesTo.contentTypes.includes(t.alias)} @change=${(
                e,
              ) => {
                w.appliesTo.contentTypes = e.target.checked
                  ? [...w.appliesTo.contentTypes, t.alias]
                  : w.appliesTo.contentTypes.filter((a) => a !== t.alias)
                this.#touch()
              }}>${t.name}</uui-checkbox>`,
          )}</div>`,
        )}
        ${property(
          'Also include',
          html`<div class="checks">${KINDS.map(
            ([kind, label]) =>
              html`<uui-checkbox label=${label} ?disabled=${!editable} ?checked=${(w.appliesTo.kinds ?? []).includes(kind)} @change=${(
                e,
              ) => {
                w.appliesTo.kinds = kindsWith(w.appliesTo.kinds, kind, e.target.checked)
                this.#touch()
              }}>${label}</uui-checkbox>`,
          )}</div>`,
        )}
      </div>
    </uui-box>`
  }

  /** Stages: the flow on the canvas, the selected stage beside it (artboard 28). */
  #renderStages(w, editable) {
    const stage = this.#stage(this._selected)
    const connectWords =
      this._connecting === true
        ? 'Click the stage to draw from'
        : this._connecting
          ? 'Now click the stage it leads to'
          : 'Connect stages'
    return html`<div class="stages">
      <uui-box class="flow">
        ${
          editable
            ? html`<div slot="header-actions" class="tools">
                <uui-button look="secondary" compact label="Add a stage" @click=${() => this.#addStage()}>Add a stage</uui-button>
                <uui-button look=${this._connecting ? 'primary' : 'secondary'} compact label=${connectWords}
                  @click=${() => {
                    this._connecting = this._connecting ? undefined : true
                  }}
                >${connectWords}</uui-button>
              </div>`
            : nothing
        }
        <div class="canvas" @pointermove=${(e) => editable && this.#pointerMove(e)} @pointerup=${() => this.#pointerUp()} @pointerleave=${() => this.#pointerUp()}>
          ${drawGraph(w.stages, {
            ends: true,
            selected: this._selected,
            groups: this._list.groups,
            onStage: (alias) => this.#onStage(alias),
            onArrow: (from, to) => editable && this.#onArrow(from, to),
            onPointerDown: (alias, event) => editable && this.#pointerDown(alias, event),
            onStageKey: (alias, event) => this.#stageKey(alias, event, editable),
          })}
          <p class="said" role="status">${this._said ?? ''}</p>
        </div>
      </uui-box>
      ${
        stage
          ? html`<uui-box class="stage" headline=${stage.name || stage.alias}>
              ${this.#renderStage(stage, editable)}
            </uui-box>`
          : nothing
      }
    </div>`
  }

  /** Whether a save was refused, so empty required fields show as invalid. */
  #hasProblems() {
    return (this._problems ?? []).length > 0
  }

  /** Whether a refused save named this stage's `field`. */
  #problemIn(stage, field) {
    const index = this._editing.stages.indexOf(stage)
    return (this._problems ?? []).some((p) => {
      const at = problemAt(p)
      return at?.index === index && at.field === field
    })
  }

  /** This stage's problems with `field`, in words, under the field. */
  #fieldProblems(stage, field) {
    const index = this._editing.stages.indexOf(stage)
    const mine = (this._problems ?? []).filter((p) => {
      const at = problemAt(p)
      return at && at.index === index && at.field === field
    })
    return mine.map((p) => html`<p class="field-problem">${describeProblem(p, this._editing)}</p>`)
  }

  #renderStage(stage, editable) {
    const earlier = [...ancestors(this._editing.stages, stage.alias)]
    const requiredKind = typeof stage.required === 'number' ? 'number' : stage.required
    return html`${property(
      'Name',
      html`<uui-input label="Name" ?readonly=${!editable} .value=${stage.name ?? ''} @input=${(
        e,
      ) => {
        stage.name = e.target.value
        if (this.#followsStage(stage))
          this.#renameStage(stage, this.#stageAliasFor(stage, stage.name))
        else this.#touch()
      }}></uui-input>`,
      'vertical',
      { mandatory: true, invalid: !stage.name?.trim() && this.#hasProblems() },
    )}
      ${property(
        'Alias',
        html`<crombolo-alias-input
          ?readonly=${!editable}
          ?saved=${!this.#fresh.has(stage)}
          .value=${stage.alias}
          @change=${(e) => {
            this.#own.add(stage)
            this.#renameStage(stage, e.target.value)
          }}
        ></crombolo-alias-input>${this.#fieldProblems(stage, 'alias')}`,
        'vertical',
        { mandatory: true, invalid: this.#problemIn(stage, 'alias') },
      )}
      ${property(
        'Approvers',
        html`${missingGroups(stage, this._list.groups).map(
          (alias) =>
            html`<p class="missing">"${alias}" is not a group here, so it gives this stage nobody to approve it.${
              editable
                ? html` <uui-button compact look="secondary" label="Remove it" @click=${() => {
                    stage.approvers = stage.approvers.filter((a) => a !== alias)
                    this.#touch()
                  }}></uui-button>`
                : nothing
            }</p>`,
        )}<div class="checks">${this._list.groups.map(
          (g) =>
            html`<uui-checkbox label=${g.name} ?disabled=${!editable} ?checked=${stage.approvers.includes(g.alias)} @change=${(
              e,
            ) => {
              stage.approvers = e.target.checked
                ? [...stage.approvers, g.alias]
                : stage.approvers.filter((a) => a !== g.alias)
              this.#touch()
            }}>${g.name}</uui-checkbox>`,
        )}</div>${this.#fieldProblems(stage, 'approvers')}`,
        'vertical',
        {
          mandatory: true,
          invalid:
            this.#problemIn(stage, 'approvers') ||
            (this.#hasProblems() && stage.approvers.length === 0),
        },
      )}
      ${property(
        'How many',
        html`${select(
          'How many',
          requiredKind,
          {
            one: 'Any one of them',
            majority: 'A majority',
            all: 'All of them',
            number: 'A number of them',
          },
          (value) => {
            stage.required = value === 'number' ? 2 : value
            this.#touch()
          },
          !editable,
        )}
        ${
          typeof stage.required === 'number'
            ? html`<uui-input class="count" type="number" min="1" label="How many" ?readonly=${!editable} .value=${String(stage.required)} @change=${(
                e,
              ) => {
                stage.required = Math.max(1, Number(e.target.value) || 1)
                this.#touch()
              }}></uui-input>`
            : nothing
        }${this.#fieldProblems(stage, 'required')}`,
      )}
      ${property(
        'Sending back goes to',
        select(
          'Sending back goes to',
          stage.sendBack,
          {
            editor: 'The editor (the request ends)',
            ...Object.fromEntries(
              earlier.map((a) => [a, `The ${this.#stage(a)?.name || a} stage`]),
            ),
          },
          (value) => {
            stage.sendBack = value
            this.#touch()
          },
          !editable,
        ),
      )}
      ${
        editable && this._editing.stages.length > 1
          ? html`<uui-button class="remove" look="secondary" color="danger" label="Remove" @click=${() => this.#removeStage(stage.alias)}></uui-button>`
          : nothing
      }`
  }

  /** Settings: Publishing and Decisions, side by side (artboard 29). */
  #renderSettings(w, editable) {
    const set = (key) => (value) => {
      w[key] = value
      this.#touch()
    }
    const toggle = (label, key, checked) =>
      html`<uui-toggle label=${label} ?disabled=${!editable} ?checked=${checked} @change=${(e) => set(key)(e.target.checked)}></uui-toggle>`
    return html`<div class="settings">
      <uui-box headline="Publishing">
        <div class="toggles">
          ${toggle('Publishers may skip it', 'publishersMaySkip', w.publishersMaySkip)}
          ${toggle('Unpublishing needs approval', 'unpublish', w.unpublish)}
          ${toggle('Requests can say when to publish', 'scheduling', w.scheduling === true)}
        </div>
      </uui-box>
      <uui-box headline="Decisions">
        ${property(
          'Self-approval',
          select('Self-approval', w.selfApproval, SELF, set('selfApproval'), !editable),
        )}
        ${property(
          'Comments on a decision',
          select('Comments on a decision', w.comments, COMMENTS, set('comments'), !editable),
        )}
        ${property(
          'When this workflow changes',
          select('When this workflow changes', w.onChange, ON_CHANGE, set('onChange'), !editable),
        )}
      </uui-box>
    </div>`
  }

  static styles = [
    choiceButtonStyles,
    css`
      .missing {
        color: var(--uui-color-danger-standalone);
      }
      :host { display: block; height: 100%; container-type: inline-size; }
      .list { padding: var(--uui-size-layout-1); display: flex; flex-direction: column; gap: var(--uui-size-space-5); }
      .toolbar { display: flex; align-items: center; justify-content: space-between; gap: var(--uui-size-space-4); }
      .off { margin: 0; padding: var(--uui-size-space-4) var(--uui-size-space-5); background: var(--uui-color-surface-alt); border-radius: var(--uui-border-radius); }
      .actions { text-align: right; white-space: nowrap; }
      .hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
      .header { display: flex; align-items: center; gap: var(--uui-size-space-3); flex: 1 1 auto; min-width: 0; }
      .header .name { flex: 1 1 auto; max-width: 640px; }
      uui-tab-group { --uui-tab-divider: var(--uui-color-border); border-left: 1px solid var(--uui-color-border); border-right: 1px solid var(--uui-color-border); }
      .notice { display: block; margin-bottom: var(--uui-size-layout-1); }
      .tools { display: flex; flex-wrap: wrap; gap: var(--uui-size-space-3); }
      .covers { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--uui-size-layout-1); }
      .covers umb-property-layout { padding-top: 0; }
      .stages { display: grid; grid-template-columns: minmax(0, 1fr) minmax(280px, 360px); gap: var(--uui-size-layout-1); align-items: start; }
      .settings { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--uui-size-layout-1); align-items: start; }
      .toggles { display: flex; flex-direction: column; gap: var(--uui-size-space-5); }
      @container (max-width: 800px) {
        .covers, .stages, .settings { grid-template-columns: minmax(0, 1fr); }
      }
      .canvas { overflow: auto; border-radius: var(--uui-border-radius); padding: var(--uui-size-space-5); min-height: 420px; touch-action: none; background-color: var(--uui-color-surface-alt); background-image: radial-gradient(var(--uui-color-border) 1px, transparent 1px); background-size: 18px 18px; }
      .stage umb-property-layout:first-of-type { padding-top: 0; }
      .remove { margin-top: var(--uui-size-space-4); }
      uui-input, uui-select { width: 100%; }
      uui-input.count { margin-top: var(--uui-size-space-3); max-width: 8em; }
      .checks { display: flex; flex-direction: column; gap: var(--uui-size-space-2); }
      .decide { display: flex; flex-direction: column; gap: var(--uui-size-layout-1); max-width: 800px; }
      .waiting { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: var(--uui-size-space-4); padding: var(--uui-size-space-4) 0; border-bottom: 1px solid var(--uui-color-divider); }
      .waiting:last-child { border-bottom: 0; }
      .who { display: flex; flex-direction: column; }
      .who span { color: var(--uui-color-text-alt); }
      uui-radio-group { display: flex; flex-direction: column; gap: var(--uui-size-space-3); }
      .said {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
        margin: 0;
      }
      .footer-info { color: var(--uui-color-text-alt); }
      .filters { display: flex; flex-wrap: wrap; gap: var(--uui-size-space-3); margin-bottom: var(--uui-size-space-4); }
      .sent { color: var(--uui-color-text-alt); }
      .field-problem { color: var(--uui-color-danger-standalone); margin: var(--uui-size-space-2) 0 0; }
      .not-saved { color: var(--uui-color-danger-standalone); }
      .affected { border: 1px solid var(--uui-color-warning); }
      ${unsafeCSS(GRAPH_STYLES)}
    `,
  ]
}

customElements.define('crombolo-workflow-designer', CromboloWorkflowDesignerElement)
