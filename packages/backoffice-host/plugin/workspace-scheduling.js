/**
 * Story 1116: *Scheduling* (`crombolo-scheduling`), the one place a workspace or a release is
 * published, given a time or sent for approval: what publishing does, what is in the way and what
 * must be agreed to first, and once it has a time, that and what may be done about it. It is given
 * what it is about, and takes nothing from the page it stands on. docs/workspaces.md, "Scheduling".
 */
import { UMB_CURRENT_USER_CONTEXT } from '@umbraco-cms/backoffice/current-user'
import { html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { changedActionRows } from './actions-model.js'
import { ask } from './ask.js'
import './callout.js'
import { changeJobs } from './change-jobs.js'
import { actionButton } from './dialog-actions.js'
import { middlewareSection } from './middleware-changes.js'
import { personOf } from './person.js'
import { releasesApi } from './releases-client.js'
import { leftToAccept, plansTogether } from './releases-model.js'
import { releasesChanged } from './releases-state.js'
import { routesSection, routesSectionStyles } from './route-changes.js'
import { lostRoutes } from './routes-model.js'
import {
  settleModel,
  theseWords,
  SCHEDULED_PROMPT_WORDS as WARNED,
} from './scheduled-prompt-model.js'
import { aboutChange } from './screen-words.js'
import { LIVE_WORDS } from './workspace-bar-model.js'
import { switchWorkspace } from './workspace-choosing.js'
import {
  heldIn,
  inRelease,
  linkedValue,
  tabWorkspace,
  toAccept,
  workspacesApi,
} from './workspace-client.js'
import { inWords, unschedule } from './workspace-go-live.js'
import {
  GO_LIVE_WORDS,
  inputsOf,
  longMoment,
  pickedTime,
  zoneWords,
} from './workspace-go-live-model.js'
import { LOSS_WORDS, lossRows } from './workspace-losses-model.js'
import './workspace-losing-pages.js'
import { readMarks } from './workspace-marks.js'
import './workspace-notifications.js'
import { withdrawWorkspace } from './workspace-request.js'
import {
  onlyToAccept,
  refusalOf,
  SKIP_LABEL,
  SKIPPED_LABEL,
  sendBody,
  whoIsAsked,
} from './workspace-request-model.js'
import {
  agreementOf,
  allSkipped,
  decidesAsk,
  formButton,
  passedOverWords,
  publishingDoes,
  readsAsk,
  resolvedAfter,
  schedulingButtons,
  schedulingLines,
  schedulingState,
  settleFirst,
  settlesConflicts,
  stillTicked,
  takesDownAgain,
  untilWrong,
  SCHEDULING_WORDS as WORDS,
} from './workspace-scheduling-model.js'
import { schedulingStyles } from './workspace-scheduling-styles.js'
import { workspacesChanged } from './workspaces-state.js'

const NO_PLAN = { pages: [], pending: [], conflicts: [], linked: [] }

/** A value as a person reads it: text as it is, anything else as it is stored, cut short. */
const valueShown = (value) => {
  if (value === null || value === undefined || value === '') return '(empty)'
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  return text.length > 400 ? `${text.slice(0, 400)}…` : text
}

const fieldOf = (conflict) =>
  conflict.words ??
  String(conflict.field)
    .split('|')[0]
    .replace(/^@name/, 'Name')

export class CromboloSchedulingElement extends UmbLitElement {
  static properties = {
    /** A workspace's view, as `GET workspaces/{key}` answers it. */
    workspace: { attribute: false },
    /** Or a release's. */
    release: { attribute: false },
    /** Or one published at its time, or with a time to unpublish: `{ at, by, wentLive, until, passedOver }`. */
    published: { attribute: false },
    /** Told what was done: `{ did: 'published' | 'scheduled' | 'sent' | 'rejected' | 'requested' | 'withdrawn' | 'declined', changeId?, forApproval? }`. */
    done: { attribute: false },
    /**
     * Story 1149: `alone` is only the conflicts of a change from another site, a card of their
     * own; `apart`, all but them.
     */
    conflicts: { attribute: false },
    _read: { state: true },
    _asked: { state: true },
    _refusal: { state: true },
    _losses: { state: true },
    _ticked: { state: true },
    _settled: { state: true },
    _when: { state: true },
    _picked: { state: true },
    _until: { state: true },
    _untilPicked: { state: true },
    _skip: { state: true },
    _changing: { state: true },
    _met: { state: true },
    _says: { state: true },
    /** What is said of a publish that takes long. */
    _waits: { state: true },
    _busy: { state: true },
    _me: { state: true },
  }

  #note = ''
  #key
  #reads = 0
  #reaching

  constructor() {
    super()
    this.#clear()
    this.consumeContext(UMB_CURRENT_USER_CONTEXT, (user) => {
      this.observe(user?.currentUser, (person) => {
        this._me = person?.unique
      })
    })
  }

  #clear() {
    this.#note = ''
    this._read = undefined
    this._asked = []
    this._refusal = undefined
    this._losses = []
    this._asksSender = true
    this._ticked = new Set()
    this._settled = []
    this._when = 'now'
    this._picked = { date: '', time: '' }
    this._until = 'none'
    this._untilPicked = { date: '', time: '' }
    this._skip = []
    this._changing = false
    this._met = undefined
    this._says = ''
    this._waits = ''
    this._busy = false
  }

  get #about() {
    return { workspace: this.workspace, release: this.release, published: this.published }
  }

  get #one() {
    return this.workspace ?? this.release
  }

  willUpdate(changed) {
    if (!['workspace', 'release', 'published'].some((name) => changed.has(name))) return
    const key = this.#one?.key
    const state = schedulingState(this.#about)
    // What was picked stays while the same one is read again, as it stood.
    if (`${key} ${state}` !== this.#key) {
      this.#clear()
      if (this.#decides) this.#asAsked()
    }
    this.#key = `${key} ${state}`
    if (key && state !== 'published' && !this._busy) this.#returned(key)
    void this.#load()
  }

  /** Story 1138: asked to be published, and the reader may: its times are theirs to change. */
  get #decides() {
    return decidesAsk(this.workspace)
  }

  /** It is to be asked for, not published: the reader may not publish all of it. */
  get #asking() {
    return this.workspace?.mayAsk === true && schedulingState(this.#about) === 'open'
  }

  /** The times it was asked with, those still ahead. */
  #asAsked() {
    const { asks, until } = this.workspace
    const ahead = (iso) => iso && new Date(iso).getTime() > Date.now()
    if (ahead(asks.publishAt)) {
      this._when = 'time'
      this._picked = inputsOf(asks.publishAt)
    }
    if (ahead(until)) {
      this._until = 'time'
      this._untilPicked = inputsOf(until)
    }
  }

  /** Brings it into view, once it is drawn; `when` `time` with *At a time* chosen. */
  reach(when) {
    this.#reaching = { when }
    if (this._read) this.requestUpdate()
  }

  updated() {
    if (!this.#reaching || !this._read) return
    const { when } = this.#reaching
    this.#reaching = undefined
    this.scrollIntoView({ block: 'start' })
    if (when !== 'time') return
    const state = schedulingState(this.#about)
    if (state === 'open') this.#pick('time')
    else if (schedulingButtons(this.#about).some((b) => b.action === 'time')) this.#act('time')
  }

  /** What it would do and what is in the way, read again after anything changes. */
  async #load() {
    const state = schedulingState(this.#about)
    if (state === 'published' || state === 'none') return
    const read = ++this.#reads
    try {
      const found = await (this.release ? this.#ofRelease() : this.#ofWorkspace(state))
      if (read !== this.#reads) return
      this._read = found
      if (!found.covered) this.#asks(found.losses, !this.#asking)
    } catch (error) {
      if (read !== this.#reads) return
      this._read = { plan: NO_PLAN, diff: {}, held: 1 }
      this._says = error.message
    }
  }

  async #ofWorkspace(state) {
    const { key, covered } = this.workspace
    const [plan, diff, held, answer] = await Promise.all([
      workspacesApi.plan(key),
      workspacesApi.diff(key).catch(() => ({})),
      heldIn(key),
      this.workspace.sent && state !== 'requested'
        ? workspacesApi.request(key).catch(() => undefined)
        : state === 'open' && covered
          ? this.#check()
          : undefined,
    ])
    const losses =
      state === 'open' || this.#decides
        ? toAccept(plan)
        : // An approval is what accepts what it approves.
          this.workspace.approvedAt || state === 'requested'
          ? []
          : leftToAccept([{ toAccept: toAccept(plan) }])
    return {
      plan,
      diff,
      held,
      covered: state === 'open' && covered,
      losses: losses.map((loss) => ({ ...loss, workspace: key })),
      notes: (plan.notes ?? []).map((note) => note.says),
      request: answer?.request,
    }
  }

  /** What all of its workspaces do, as one publish does it. */
  async #ofRelease() {
    const keys = this.release.workspaces.flatMap((member) => (member.key ? [member.key] : []))
    const planOf = async (key) => {
      const plan = await workspacesApi.plan(key).catch(() => ({}))
      return {
        ...plan,
        toAccept: (plan.toAccept ?? []).map((loss) => ({ ...loss, workspace: key })),
      }
    }
    const [plans, diffs, tried] = await Promise.all([
      Promise.all(keys.map(planOf)),
      Promise.all(keys.map((key) => workspacesApi.diff(key).catch(() => ({})))),
      schedulingButtons(this.#about).some((b) => b.action !== 'unschedule') ||
      schedulingState(this.#about) === 'open'
        ? releasesApi.tryOut(this.release.key)
        : {},
    ])
    return {
      plan: { ...NO_PLAN, ...plansTogether(plans) },
      diff: {
        files: diffs.flatMap((diff) => diff.files ?? []),
        routes: diffs.flatMap((diff) => diff.routes ?? []),
        middleware: diffs.flatMap((diff) => diff.middleware ?? []),
        actions: diffs.flatMap((diff) => diff.actions ?? []),
      },
      held: 1,
      losses: leftToAccept([...plans, tried]),
      notes: tried.warnings ?? [],
    }
  }

  /** What is to accept now, those ticked before still ticked. */
  #asks(losses, asksSender = true) {
    this._losses = losses
    this._asksSender = asksSender
    this._ticked = stillTicked(this._ticked, losses)
  }

  /** What Send posts, with what is picked now. */
  #sending(accept = []) {
    const { date, time } = this._picked
    return sendBody({
      note: this.#note,
      when: this._when,
      at: date && time ? `${date}T${time}` : '',
      until: this.#untilAsked(),
      skip: this._skip,
      accept,
    })
  }

  /** The send asked first, nothing sent: who it goes to, or what to settle. */
  async #check() {
    const { note: _note, ...asked } = this.#sending()
    try {
      const checked = await workspacesApi.send(this.workspace.key, { check: true, ...asked })
      this.#checked(checked)
      this._refusal = undefined
    } catch (error) {
      this.#refused(error)
    }
  }

  #checked(answer) {
    if (Array.isArray(answer?.workflows)) this._asked = whoIsAsked(answer.workflows, this._skip)
    if (Array.isArray(answer?.toAccept)) this.#asks(answer.toAccept, answer.asksSender === true)
  }

  #refused(error) {
    this.#checked(error.body)
    this._refusal = onlyToAccept(error) ? undefined : refusalOf(error)
  }

  /** Whether it is sent for approval, or with every approval skipped, published by the same call. */
  get #sends() {
    return Boolean(this._read?.covered)
  }

  /** Whether a time to unpublish may be given: a workspace's, that puts a page up. */
  get #offersUntil() {
    return Boolean(this.workspace) && takesDownAgain(this._read?.plan) !== ''
  }

  /** The time picked to unpublish; null for *No time*, and undefined where none is asked. */
  #untilAsked() {
    if (!this.#offersUntil) return undefined
    return this._until === 'time' ? (pickedTime(this._untilPicked) ?? null) : null
  }

  get #isOpen() {
    return schedulingState(this.#about) === 'open' || this.#decides
  }

  /** Whether *At a time* is chosen with no time yet. */
  get #untilMissing() {
    return this.#offersUntil && this._until === 'time' && !pickedTime(this._untilPicked)
  }

  #untilChanged(change) {
    Object.assign(this, change)
    this._says = ''
    if (this.#sends && !this.#untilMissing) void this.#check()
  }

  #pick(when) {
    this._when = when
    this._says = ''
    if (this.#sends) void this.#check()
  }

  #time(change) {
    this._picked = { ...this._picked, ...change }
    this._says = ''
    if (this.#sends && pickedTime(this._picked)) void this.#check()
  }

  #skipping(alias, on) {
    this._skip = on ? [...this._skip, alias] : this._skip.filter((a) => a !== alias)
    void this.#check()
  }

  #tick(agreed, on) {
    const ticked = new Set(this._ticked)
    if (on) ticked.add(agreed)
    else ticked.delete(agreed)
    this._ticked = ticked
  }

  async #does(work) {
    this._busy = true
    this._says = ''
    try {
      await work()
    } catch (error) {
      this._says = inWords(error).message
      void this.#load()
    } finally {
      this._busy = false
    }
  }

  /** Published, given the time `at`, or sent, `more` holding what was answered of what it met. */
  async #go(at, more = {}) {
    await this.#does(async () => {
      if (at && new Date(at).getTime() <= Date.now()) {
        this._says = GO_LIVE_WORDS.past
        return
      }
      // Asked where its row is shown; left as it is otherwise.
      const until = this.#sends || this._changing || this.#isOpen ? this.#untilAsked() : undefined
      const wrong = untilWrong(until ?? (this._changing ? '' : this.workspace?.until), at)
      if (wrong) {
        this._says = wrong
        if (!this.#sends && !this._changing && !this.#isOpen) this.#change(at ? 'time' : 'until')
        return
      }
      const lost = this.workspace?.approvedAt ? lostRoutes(this._read.diff.routes) : []
      const accept = [...lost.map((route) => route.accept), ...this._ticked]
      const { key } = this.#one
      let answer
      try {
        const asked = {
          // Left out, one asked for goes at the time it was asked with.
          at: this.#decides ? (at ?? null) : at,
          ...(this.#decides ? { note: this.#note } : {}),
          until,
          accept,
          ...more,
        }
        const sending = this.#sending(this._asksSender ? accept : [])
        answer = await (at && !this.#sends
          ? this.#api.publish(key, asked)
          : changeJobs.wait({
              kind: 'publish',
              place: key,
              // Sent past every approval, it is published at once.
              send: this.#sends
                ? (headers) => workspacesApi.send(key, sending, more.ahead, headers)
                : (headers) => this.#api.publish(key, asked, headers),
              tell: this.#tells(key),
            }))
      } catch (error) {
        const { conflicts, operationStatus, scheduled } = error.body ?? {}
        if (Array.isArray(conflicts) && conflicts[0]?.with) {
          this._met = { at, more, conflicts, picks: {} }
          return
        }
        if (operationStatus === 'ScheduledChange' && scheduled?.length > 0 && !more.ahead) {
          this._met = { at, more, scheduled }
          return
        }
        if (!this.#sends) throw error
        this.#refused(error)
        return
      }
      this._met = undefined
      this._changing = false
      const sent = this.#sends && answer?.state !== 'published'
      await this.#finished(sent ? 'sent' : at ? 'scheduled' : 'published', answer)
    })
  }

  get #api() {
    return this.release ? releasesApi : workspacesApi
  }

  /** Says a line of the one it is of, while that is the one shown. */
  #tells(key) {
    return (line) => {
      if (this.#one?.key === key) this._waits = line
    }
  }

  /** Come back to while it is still published, it waits on as if it had never been left. */
  #returned(key) {
    const ending = changeJobs.returned(key, this.#tells(key))
    if (ending)
      void this.#does(async () => {
        const answer = await ending
        // One sent past its approvals may have come back instead.
        const did = answer?.state && answer.state !== 'published' ? 'sent' : 'published'
        if (this.#one?.key === key) await this.#finished(did, answer)
      })
  }

  async #finished(did, answer) {
    // Published, a workspace is closed: a tab that was in it is in Main from here.
    if (did === 'published') await this.#leave()
    // Left while it was published, nobody is taken anywhere.
    if (this.isConnected)
      this.done?.({ did, changeId: answer?.changeId, forApproval: answer?.forApproval })
    this.#changed()
  }

  async #leave() {
    if (this.workspace && tabWorkspace()?.key === this.workspace.key)
      await switchWorkspace(null, { force: true, reopen: false }).catch(() => {})
  }

  #changed() {
    workspacesChanged()
    releasesChanged()
    readMarks()
  }

  /** Story 1138: asked for, of the groups chosen, with the times picked. */
  #request({ groups, note }) {
    return this.#does(async () => {
      const at = this._when === 'time' ? pickedTime(this._picked) : undefined
      const until = this.#untilAsked()
      const wrong =
        at && new Date(at).getTime() <= Date.now() ? GO_LIVE_WORDS.past : untilWrong(until, at)
      if (wrong) {
        this._says = wrong
        return
      }
      await workspacesApi.requestPublish(this.workspace.key, { groups, note, at, until })
      await this.#finished('requested')
    })
  }

  #withdraw() {
    return this.#does(async () => {
      if (await withdrawWorkspace(this, this.workspace)) await this.#finished('withdrawn')
    })
  }

  #decline() {
    return this.#does(async () => {
      await workspacesApi.decline(this.workspace.key, this.#note)
      await this.#finished('declined')
    })
  }

  #act(action) {
    const { goLive } = this.#one
    if (action === 'publish') return this.#go()
    if (action === 'mine' || action === 'settle') return this.#go(goLive.at)
    if (action === 'time') return this.#change('time')
    return this.#does(async () => {
      if (action === 'withdraw') await withdrawWorkspace(this, this.workspace)
      else if (this.release) {
        await releasesApi.unschedule(this.release.key)
        this.#changed()
      } else await unschedule(this.workspace)
    })
  }

  /** Its times to be changed: both, or with `until` only when it is unpublished. */
  #change(what) {
    const { goLive, until } = this.#one
    this._changing = what
    this._when = what === 'time' ? 'time' : 'now'
    this._picked = goLive && what === 'time' ? inputsOf(goLive.at) : { date: '', time: '' }
    this._until = until ? 'time' : 'none'
    this._untilPicked = until ? inputsOf(until) : { date: '', time: '' }
  }

  /** A conflict with Main, or with its copy on another site, settled. */
  #settle(conflict, side) {
    const { key } = this.workspace
    return this.#does(async () => {
      if (conflict.site) await workspacesApi.answerLinked(key, conflict, side)
      else await workspacesApi.answer(key, conflict.key, conflict.field, side, conflict.against)
      this._settled = [...this._settled, { ...conflict, side }]
      await this.#load()
      workspacesChanged()
    })
  }

  async #rejected() {
    await this.#leave()
    this.done?.({ did: 'rejected' })
    this.#changed()
  }

  /** Story 457: a change from another site rejected whole. */
  #reject() {
    const { key, name } = this.workspace
    return this.#does(async () => {
      const yes = await ask(this, {
        headline: `Reject ${name}?`,
        content: 'The changes it holds are discarded, and nothing of them reaches Main.',
        confirmLabel: WORDS.reject,
      })
      if (!yes) return
      await workspacesApi.discard(key)
      await this.#rejected()
    })
  }

  /**
   * Story 458: the same, and this site's changes behind its conflicts downloaded as one change, to
   * be staged where its changes were made.
   */
  #sendBack() {
    const { key, name } = this.workspace
    return this.#does(async () => {
      const yes = await ask(this, {
        headline: `Reject ${name} and send it back?`,
        content:
          "The changes it holds are discarded, and this site's changes behind its conflicts download as one change. Stage that where the changes were made, settle it there, and send what it publishes back here.",
        confirmLabel: WORDS.sendBack,
      })
      if (!yes) return
      const sent = await workspacesApi.sendBack(key)
      const link = document.createElement('a')
      link.href = URL.createObjectURL(sent.blob)
      link.download = sent.filename
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
      await this.#rejected()
    })
  }

  /** What stops whoever reads it from publishing; sent for approval, the check says it instead. */
  #stops() {
    if (this.#sends || this.#asking) return []
    return this._read.plan.refusals ?? []
  }

  /** Whether all there is to agree to is ticked. */
  #agreed() {
    return (
      !this._busy &&
      (!this._asksSender || this._losses.every((loss) => this._ticked.has(agreementOf(loss))))
    )
  }

  /** The same, with nothing left to settle. One that is read only is settled nowhere: it is refused. */
  #ready() {
    const { plan } = this._read
    return (
      this.#agreed() &&
      this.#stops().length === 0 &&
      (plan.conflicts ?? []).length + (plan.linked ?? []).length === 0 &&
      !(plan.pending ?? []).some((p) => p.conflict) &&
      !(plan.waiting?.length > 0) &&
      !(this.#sends && this._refusal)
    )
  }

  #row(name, does, content, className = '') {
    return html`<div class=${`row ${className}`}>
      <div class="name"><strong>${name}</strong>${does ? html`<span class="quiet">${does}</span>` : nothing}</div>
      ${content}
    </div>`
  }

  #buttons(...actions) {
    const shown = actions.filter(Boolean)
    return shown.length === 0
      ? nothing
      : html`<div class="row ends">${shown.map((action) => actionButton(action))}</div>`
  }

  #radio(when, label) {
    return html`<label class="pick">
      <input
        type="radio"
        name="when"
        .checked=${this._when === when}
        @change=${() => this.#pick(when)}
      />
      ${label}
    </label>`
  }

  #timeInputs(part, picked = this._picked, change = (more) => this.#time(more)) {
    const input = (type, label) => html`<label class="time">
      <span class="quiet">${label}</span>
      <input
        type=${type}
        aria-label=${`${part}, ${label.toLowerCase()}`}
        .value=${picked[type]}
        @input=${(event) => change({ [type]: event.currentTarget.value })}
      />
    </label>`
    return html`${input('date', GO_LIVE_WORDS.date)}${input('time', GO_LIVE_WORDS.time)}<span class="zone quiet">${zoneWords()}</span>`
  }

  /** Story 1117: when the pages it puts up are unpublished again. */
  #unpublishing() {
    if (!this.#offersUntil) return nothing
    const radio = (when, label) => html`<label class="pick">
      <input
        type="radio"
        name="until"
        .checked=${this._until === when}
        @change=${() => this.#untilChanged({ _until: when })}
      />
      ${label}
    </label>`
    return this.#row(
      WORDS.unpublish,
      takesDownAgain(this._read.plan),
      html`<fieldset class="when">
          <legend class="unseen">${WORDS.unpublish}</legend>
          ${radio('none', WORDS.noTime)} ${radio('time', WORDS.atTime)}
        </fieldset>
        ${
          this._until === 'time'
            ? this.#timeInputs(WORDS.unpublish, this._untilPicked, (more) =>
                this.#untilChanged({ _untilPicked: { ...this._untilPicked, ...more } }),
              )
            : nothing
        }`,
    )
  }

  /** The parts of what it does said under the count. */
  #doing() {
    const { does, also } = publishingDoes(this._read.plan, this._read.diff.files)
    const over = passedOverWords(this.workspace?.passedOver)
    return html`${does}${(over ? [...also, over] : also).map((line) => html`<span class="also">${line}</span>`)}`
  }

  #conflict(conflict, other, mayKeep) {
    const { mineIn, keepMine } = this.#sideWords()
    const theirs = conflict.site ?? 'Main'
    const value = (held) => valueShown(conflict.site ? linkedValue(conflict, held) : held)
    return html`<div class="card conflict-card">
      <span><strong>${conflict.name ?? conflict.key}</strong>${conflict.kind === 'file' ? nothing : html` · ${fieldOf(conflict)}`}</span>
      ${!mayKeep && conflict.lastChange ? html`<span class="quiet">Last changed here by ${conflict.lastChange.name ?? conflict.lastChange.key}</span>` : nothing}
      ${
        conflict.hidden
          ? html`<p class="quiet">You may not see "${conflict.name}".</p>`
          : html`<div class="sides">
              <div class="side">
                <span class="quiet">${mineIn}</span>
                <span class="value">${value(conflict.mine)}</span>
                ${mayKeep ? html`<uui-button look="primary" label=${keepMine} ?disabled=${this._busy} @click=${() => this.#settle(conflict, 'mine')}></uui-button>` : nothing}
              </div>
              <div class="side">
                <span class="quiet">${other}</span>
                <span class="value">${value(conflict.theirs)}</span>
                ${mayKeep ? html`<uui-button look="outline" label=${`Keep ${theirs}'s`} ?disabled=${this._busy} @click=${() => this.#settle(conflict, 'theirs')}></uui-button>` : nothing}
              </div>
            </div>`
      }
    </div>`
  }

  /** Whether it is a change with no workspace. */
  get #changeOnly() {
    return this.workspace?.changeOnly === true || this.workspace?.staged === true
  }

  /** What the server says of its workspace, said of the change where it is only that. */
  #said(says) {
    return this.#changeOnly ? aboutChange(says) : says
  }

  #sideWords() {
    return this.#changeOnly
      ? { mineIn: 'In the change', keepMine: "Keep the change's", kept: "kept the change's" }
      : {
          mineIn: 'In this workspace',
          keepMine: "Keep the workspace's",
          kept: "kept the workspace's",
        }
  }

  /** What it and Main, or it and its copy on another site, both changed. */
  #conflicts() {
    const { conflicts = [], linked = [] } = this._read.plan
    const first = resolvedAfter(this.#about, this._read.request)
    const mayKeep = !first && settlesConflicts(this.workspace)
    const settled = (site) => this._settled.filter((one) => Boolean(one.site) === site)
    const block = (title, open, done, other) =>
      open.length + done.length === 0
        ? nothing
        : html`<div class="block">
            ${title ? html`<h3>${title}</h3>` : nothing}
            ${first && open.length > 0 ? html`<p class="quiet">${first}</p>` : nothing}
            ${open.map((one) => this.#conflict(one, other(one), mayKeep))}
            ${done.map(
              (one) => html`<div class="card settled">
                <span><strong>${one.name ?? one.key}</strong>${one.kind === 'file' ? nothing : html` · ${fieldOf(one)}`}</span>
                <span class="quiet">Resolved: ${one.side === 'mine' ? this.#sideWords().kept : `kept ${one.site ?? 'Main'}'s`}.</span>
              </div>`,
            )}
          </div>`
    const site = [...linked, ...settled(true)][0]?.site
    return html`${block(this.conflicts === 'alone' ? '' : 'Conflicts with Main', conflicts, settled(false), () => 'In Main')}
    ${block(`Conflicts with ${site}`, linked, settled(true), () => `On ${site}`)}`
  }

  #accepting() {
    if (this._losses.length === 0) return nothing
    return html`<div class="block">
      <h3 id="to-accept">${this._asksSender ? LOSS_WORDS.toAccept : LOSS_WORDS.forApprover}</h3>
      <ul aria-labelledby="to-accept">
        ${lossRows(this._losses).map((row, at) => {
          const loss = this._losses[at]
          const pages = html`<crombolo-losing-pages
            .loss=${row}
            .read=${workspacesApi.losing(loss.workspace ?? this.workspace?.key)}
          ></crombolo-losing-pages>`
          return html`<li class="card tick">
            ${
              this._asksSender
                ? html`<input
                    id=${`accept-${at}`}
                    type="checkbox"
                    .checked=${this._ticked.has(row.accept)}
                    @change=${(event) => this.#tick(row.accept, event.currentTarget.checked)}
                  />`
                : nothing
            }
            <span class="name"><label for=${`accept-${at}`}><strong>${row.title}</strong></label>${pages}</span>
          </li>`
        })}
      </ul>
    </div>`
  }

  /** What stops it, what must be settled or agreed to, and what is only to be known. */
  #inTheWay(settles = true) {
    const { plan, diff, notes } = this._read
    const refusal = this.#sends ? this._refusal : undefined
    const inConflict = (plan.conflicts ?? []).length + (plan.linked ?? []).length > 0
    const arriving = (plan.pages ?? []).filter((p) => p.arrives).map((p) => p.name)
    const actions = changedActionRows(diff.actions)
    const lists = [diff.routes, diff.middleware, actions].some((one) => one?.length > 0)
    return html`${this.#stops().map((says) => html`<crombolo-callout kind="warning">${this.#said(says)}</crombolo-callout>`)}
      ${
        refusal && !inConflict
          ? html`<crombolo-callout headline=${this.#said(refusal.says)}>
              ${refusal.items.length > 0 ? html`<ul>${refusal.items.map((item) => html`<li>${this.#said(item)}</li>`)}</ul>` : nothing}
            </crombolo-callout>`
          : nothing
      }
      ${arriving.length > 0 ? html`<crombolo-callout kind="warning">${LIVE_WORDS.arrives(arriving)}</crombolo-callout>` : nothing}
      ${(plan.pending ?? []).filter((p) => p.conflict).map((p) => html`<crombolo-callout kind="warning">${p.name ? html`<strong>${p.name}</strong> ` : nothing}${p.conflict}</crombolo-callout>`)}
      ${
        lists
          ? html`<div class="block lists">
              ${routesSection(diff.routes)} ${middlewareSection(diff.middleware)}
              ${
                actions.length > 0
                  ? html`<div class="field actions">
                      <h3>Actions</h3>
                      <p class="quiet">Anyone can send to these from the site.</p>
                      <ul>
                        ${actions.map((a) => html`<li class="card line"><code>${a.id}</code><uui-tag look="secondary">${a.says}</uui-tag></li>`)}
                      </ul>
                    </div>`
                  : nothing
              }
            </div>`
          : nothing
      }
      ${
        plan.waiting?.length > 0
          ? html`<div class="block"><h3>Waiting for an extension</h3>${plan.waiting.map((words) => html`<div class="card">${words}</div>`)}</div>`
          : nothing
      }
      ${settles && this.conflicts !== 'apart' ? this.#conflicts() : nothing} ${this.#accepting()}
      ${
        notes?.length > 0
          ? html`<div class="block"><h3>To know</h3>${notes.map((says) => html`<div class="card">${this.#said(says)}</div>`)}</div>`
          : nothing
      }`
  }

  /** Story 789: what it met among what is scheduled, answered here and asked again. */
  #meeting() {
    const { at, more, conflicts, picks, scheduled } = this._met
    const cancel = {
      kind: 'secondary',
      label: WORDS.cancel,
      onClick: () => {
        this._met = undefined
      },
    }
    if (scheduled)
      return html`<div class="block">
          <div class="warning" role="status">
            ${scheduled.map((change) => html`<div>${theseWords(change)}</div>`)}
          </div>
        </div>
        ${this.#buttons(cancel, {
          kind: 'primary',
          label: at || this._when === 'time' ? WARNED.scheduleAnyway : WARNED.publish,
          disabled: this._busy,
          onClick: () => this.#go(at, { ...more, ahead: true }),
        })}`
    const model = settleModel(conflicts, { name: this.#one.name, at })
    const taken = (id) => picks[id] ?? 'mine'
    return html`<div class="block">
        <h3>${model.title}</h3>
        ${model.conflicts.map(
          (conflict) => html`<fieldset data-conflict=${conflict.id}>
            <legend><strong>${conflict.name}</strong> ${conflict.what}</legend>
            <div class="sides">
              ${conflict.choices.map(
                (choice) => html`<label class="side choice">
                  <span class="pick">
                    <input
                      type="radio"
                      name=${conflict.id}
                      value=${choice.take}
                      .checked=${taken(conflict.id) === choice.take}
                      @change=${() => {
                        this._met = {
                          ...this._met,
                          picks: { ...picks, [conflict.id]: choice.take },
                        }
                      }}
                    />
                    <strong>${choice.name}</strong>
                  </span>
                  <span class="quiet">${choice.when}</span>
                  ${
                    choice.value
                      ? conflict.file
                        ? html`<pre>${choice.value}</pre>`
                        : html`<span class="value">${choice.value}</span>`
                      : nothing
                  }
                </label>`,
              )}
            </div>
          </fieldset>`,
        )}
      </div>
      ${this.#buttons(cancel, {
        kind: 'primary',
        label: WORDS.schedule,
        disabled: this._busy,
        onClick: () =>
          this.#go(at, {
            ...more,
            answers: {
              ...more.answers,
              ...Object.fromEntries(conflicts.map(({ id }) => [id, taken(id)])),
            },
          }),
      })}`
  }

  #approval() {
    return this._asked.length === 0
      ? nothing
      : this.#row(
          WORDS.approval,
          '',
          html`<ul class="asked" aria-label=${WORDS.approval}>
            ${this._asked.map(
              (row) => html`<li>
                <span class="name"><strong>${row.name}</strong><span class="quiet">${row.covers}</span></span>
                ${row.skipped ? html`<uui-tag look="secondary">${SKIPPED_LABEL}</uui-tag>` : nothing}
                ${
                  row.maySkip
                    ? html`<label class="pick">
                        <input
                          type="checkbox"
                          .checked=${row.skipped}
                          @change=${(event) => this.#skipping(row.alias, event.currentTarget.checked)}
                        />
                        ${SKIP_LABEL}
                      </label>`
                    : nothing
                }
              </li>`,
            )}
          </ul>`,
          'top',
        )
  }

  #open() {
    const { plan, diff, covered } = this._read
    const staged = this.workspace?.staged === true
    const part = this.release ? WORDS.publish : publishingDoes(plan, diff.files).part
    const asks = covered && !allSkipped(this._asked)
    const [asking, decides] = [this.#asking, this.#decides]
    const may =
      decides || (covered ? this.workspace.member !== false : this.#one.mayPublish === true)
    const timed = this._when === 'time'
    const toSettle = this.conflicts === 'apart' ? (plan.conflicts ?? []).length : 0
    // With every approval skipped there is nothing to hold it for.
    const holds = this._when === 'hold' && !asks
    return html`${this.#inTheWay()}
      ${this.#row(
        part,
        this.#doing(),
        html`<fieldset class="when">
            <legend class="unseen">${part}</legend>
            ${this.#radio('now', WORDS.now)} ${this.#radio('time', WORDS.atTime)}
            ${asks || holds ? this.#radio('hold', WORDS.hold) : nothing}
          </fieldset>
          ${timed ? this.#timeInputs(part) : nothing}`,
      )}
      ${this.#unpublishing()}
      ${covered ? this.#approval() : nothing}
      ${
        asks || decides
          ? this.#row(
              WORDS.note,
              '',
              html`<textarea
                rows="2"
                aria-label=${WORDS.note}
                .value=${this.#note}
                @input=${(event) => {
                  this.#note = event.currentTarget.value
                }}
              ></textarea>`,
              'top',
            )
          : nothing
      }
      ${this.#wrong()}
      ${
        this._met
          ? this.#meeting()
          : asking
            ? nothing
            : html`${may ? nothing : html`<div class="row quiet">${this.#said(WORDS.notYours)}</div>`}
            ${may && toSettle > 0 ? html`<div class="row">${settleFirst(toSettle)}</div>` : nothing}
            ${this.#buttons(
              staged &&
                may && {
                  kind: 'danger',
                  label: WORDS.reject,
                  disabled: this._busy,
                  onClick: () => this.#reject(),
                },
              staged &&
                may &&
                (plan.conflicts?.length > 0 || plan.files?.conflicts?.length > 0) && {
                  kind: 'secondary',
                  label: WORDS.sendBack,
                  disabled: this._busy,
                  onClick: () => this.#sendBack(),
                },
              decides && {
                kind: 'secondary',
                label: WORDS.decline,
                disabled: this._busy,
                onClick: () => this.#decline(),
              },
              {
                kind: 'primary',
                label: formButton({
                  part,
                  when: this._when,
                  until: this.#offersUntil && this._until === 'time',
                  covered,
                  asked: this._asked,
                  staged,
                }),
                disabled:
                  !may ||
                  holds ||
                  !this.#ready() ||
                  (timed && !pickedTime(this._picked)) ||
                  this.#untilMissing,
                onClick: () => this.#go(timed ? pickedTime(this._picked) : undefined),
              },
            )}`
      }`
  }

  #wrong() {
    return html`${this._waits ? html`<p class="waits quiet" role="status">${this._waits}</p>` : nothing}
      ${this._says ? html`<p class="wrong" role="alert">${this.#said(this._says)}</p>` : nothing}`
  }

  /** One that is sent, held, or has a time. */
  #standing(state) {
    const about = this.#about
    const request = this._read?.request
    const lines = schedulingLines(about, { request })
    const buttons = schedulingButtons(about, { request, me: this._me })
    const acts = buttons.some((b) => !['unschedule', 'withdraw'].includes(b.action))
    const asked = acts && (state !== 'scheduled' || this._changing)
    const ready = !asked || this.#agreed()
    const refused = this.workspace?.asks?.told ? this.workspace.asks.refusals : []
    return html`${asked ? this.#inTheWay(false) : nothing}
      ${this._read && !this.release && this.conflicts !== 'apart' ? this.#conflicts() : nothing}
      ${refused.map((says) => html`<crombolo-callout kind="warning">${this.#said(says)}</crombolo-callout>`)}
      ${this.#row(
        this.release
          ? WORDS.publish
          : publishingDoes(this._read?.plan, this._read?.diff.files).part,
        this._read ? this.#doing() : passedOverWords(this.published?.passedOver),
        html`<div class="stands">
            <span>${lines.says}</span>
            ${lines.due ? html`<span class="quiet">${lines.due}.</span>` : nothing}
            ${lines.warning ? html`<span class="warned" role="status">${lines.warning}.</span>` : nothing}
          </div>
          ${lines.by ? html`<span title=${this.#one?.goLive ? longMoment(this.#one.goLive.at) : nothing}>${personOf(lines.by)}</span>` : nothing}
          ${this._changing === 'time' ? html`<div class="when">${this.#timeInputs(WORDS.publish)}</div>` : nothing}`,
      )}
      ${
        this._changing
          ? this.#unpublishing()
          : lines.until && (state !== 'requested' || takesDownAgain(this._read?.plan))
            ? this.#row(
                WORDS.unpublish,
                takesDownAgain(this._read?.plan),
                html`<div class="stands"><span>${lines.until}</span></div>`,
              )
            : nothing
      }
      ${
        lines.approval
          ? this.#row(
              WORDS.approval,
              '',
              html`<span>${lines.approval}</span>${lines.approved ? html`<uui-tag look="secondary" color="positive">${WORDS.approved}</uui-tag>` : nothing}`,
            )
          : nothing
      }
      ${this.#wrong()}
      ${
        this._met
          ? this.#meeting()
          : this._changing
            ? this.#buttons(
                {
                  kind: 'secondary',
                  label: WORDS.cancel,
                  onClick: () => {
                    this._changing = false
                    this._says = ''
                  },
                },
                {
                  kind: 'primary',
                  label: this._changing === 'time' ? WORDS.schedule : WORDS.publish,
                  disabled:
                    !ready ||
                    this.#untilMissing ||
                    (this._changing === 'time' && !pickedTime(this._picked)),
                  onClick: () =>
                    this.#go(this._changing === 'time' ? pickedTime(this._picked) : undefined),
                },
              )
            : this.#buttons(
                ...buttons
                  .toSorted((a, b) => Number(a.primary ?? false) - Number(b.primary ?? false))
                  .map(({ action, label, primary }) => ({
                    kind: primary ? 'primary' : 'secondary',
                    label,
                    disabled:
                      this._busy || (['publish', 'mine', 'settle'].includes(action) && !ready),
                    onClick: () => this.#act(action),
                  })),
              )
      }`
  }

  render() {
    const state = schedulingState(this.#about)
    if (state === 'none') return nothing
    if (state !== 'published') {
      if (!this._read) return nothing
      const { conflicts = [], linked = [] } = this._read.plan
      const met = conflicts.length + linked.length + this._settled.length > 0
      if (state === 'open' && !this._read.held && !met) return nothing
      if (this.conflicts === 'alone')
        return met
          ? html`<section aria-label=${WORDS.conflicts}>
              <h2>${WORDS.conflicts}</h2>
              ${this.#conflicts()}${this.#wrong()}
            </section>`
          : nothing
    }
    const content =
      state === 'open' || this.#decides
        ? this.#open()
        : state === 'in-release'
          ? html`${this.#conflicts()}${this.#row(inRelease(this.workspace.release), '', nothing)}${this.#wrong()}`
          : this.#standing(state)
    return html`<section aria-label=${WORDS.title}>
      <h2>${WORDS.title}</h2>
      ${content}
    </section>
    ${this.#notifications(state)}`
  }

  /** Story 1138: who is asked to publish it, or was. */
  #notifications(state) {
    if (
      !this.#asking &&
      (state !== 'requested' || !this.workspace.asks || readsAsk(this.workspace))
    )
      return nothing
    return html`<crombolo-notifications
      .workspace=${this.workspace}
      .part=${publishingDoes(this._read?.plan, this._read?.diff.files).part}
      ?ready=${this.workspace.asks ? !this._busy : this.#mayRequest()}
      .request=${(asked) => this.#request(asked)}
      .withdraw=${() => this.#withdraw()}
    ></crombolo-notifications>`
  }

  /** Whether what is asked for is as it must be: settled, with each time there. */
  #mayRequest() {
    const timed = this._when === 'time'
    return this.#ready() && !this.#untilMissing && !(timed && !pickedTime(this._picked))
  }

  static styles = [...routesSectionStyles, schedulingStyles]
}

if (!customElements.get('crombolo-scheduling'))
  customElements.define('crombolo-scheduling', CromboloSchedulingElement)
