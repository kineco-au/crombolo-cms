/**
 * What the screens about releases share (story 790): the workspaces to tick, the conflicts between
 * them with each value to pick, and the dialogs that add, settle, publish and give a time.
 */
import { html, nothing, render } from '@umbraco-cms/backoffice/external/lit'
import { ask } from './ask.js'
import { actionElement } from './dialog-actions.js'
import { pageDialog } from './dialog-styles.js'
import { personOf } from './person.js'
import { releasesApi } from './releases-client.js'
import {
  canSettle,
  conflictModel,
  counted,
  memberAbout,
  memberOwner,
  memberTag,
  picksFor,
  plansTogether,
  releaseHolds,
  takeOutAsks,
  timesAsk,
  RELEASE_WORDS as WORDS,
} from './releases-model.js'
import { releasesChanged, showReleases } from './releases-state.js'
import { lostContent } from './route-changes.js'
import { lostRoutes } from './routes-model.js'
import { inRelease, workspacesApi } from './workspace-client.js'
import { askPublish, askTime, inWords, planOf, timeInputs, toTick } from './workspace-go-live.js'
import { inputsOf } from './workspace-go-live-model.js'
import { workspacesChanged } from './workspaces-state.js'

export const tagged = (tag) =>
  tag
    ? html`<span
        class="tag"
        style=${`background:${tag.background};color:${tag.color}`}
        >${tag.says}</span
      >`
    : nothing

const changed = () => {
  workspacesChanged()
  releasesChanged()
}

/**
 * The workspaces a person may put in a release and what they meet, ticked and answered:
 * `draw()` is called whenever what is shown changed.
 */
export class Choosing {
  candidates = undefined
  ticked = new Set()
  conflicts = []
  times = []
  picks = {}
  says = ''
  #read = 0

  /** @param {{ draw: () => void, into?: string, ticked?: string[] }} options */
  constructor({ draw, into, ticked = [] }) {
    this.draw = draw
    this.into = into
    for (const key of ticked) this.ticked.add(key)
  }

  async load() {
    const all = await releasesApi.workspaces()
    this.candidates = all.filter((one) => !this.into || one.release?.key !== this.into)
    for (const key of [...this.ticked])
      if (!this.candidates.some((one) => one.key === key && !one.release)) this.ticked.delete(key)
    await this.check()
  }

  tick(key, on) {
    if (on) this.ticked.add(key)
    else this.ticked.delete(key)
    this.draw()
    void this.check()
  }

  /** What those ticked meet, the last asked for winning. */
  async check() {
    const read = ++this.#read
    const met =
      this.ticked.size === 0
        ? { conflicts: [], times: [] }
        : await releasesApi.check([...this.ticked], this.into).catch((error) => {
            if (read === this.#read) this.says = inWords(error).message
            return undefined
          })
    if (read !== this.#read) return
    if (met) Object.assign(this, { ...met, says: '', picks: picksFor(met.conflicts, this.picks) })
    this.draw()
  }

  pick(id, take) {
    this.picks = { ...this.picks, [id]: take }
    this.draw()
  }

  /** What is sent with them; undefined where a time of theirs was not let go. */
  async asked(host) {
    await this.check()
    if (this.times.length > 0 && !(await ask(host, timesAsk(this.times)))) return undefined
    return {
      workspaces: [...this.ticked],
      settle: this.picks,
      ...(this.times.length > 0 ? { dropTimes: true } : {}),
    }
  }

  /** Each to tick, with whose it is and where it stands. */
  list() {
    if (!this.candidates) return html`<uui-loader-bar></uui-loader-bar>`
    if (this.candidates.length === 0) return html`<p class="none">${WORDS.empty}</p>`
    return html`<div class="ticks">
      ${this.candidates.map(
        (one) => html`<label class=${one.release ? 'tick held' : 'tick'}>
          <input
            type="checkbox"
            value=${one.key}
            .checked=${this.ticked.has(one.key)}
            ?disabled=${Boolean(one.release)}
            @change=${(event) => this.tick(one.key, event.currentTarget.checked)}
          />
          <span class="words"><strong>${one.name}</strong> <span>${memberLine(one)}</span></span>
          ${one.release ? html`<span class="in">${inRelease(one.release)}</span>` : tagged(memberTag(one))}
        </label>`,
      )}
    </div>`
  }

  settling() {
    return conflictChoices(this.conflicts, this.picks, (id, take) => this.pick(id, take))
  }
}

/** Whose a workspace in a release is, and how much it changes. */
export const memberLine = (member, counts = true) => {
  const owner = memberOwner(member)
  const about = counts ? memberAbout(member) : ''
  return owner ? personOf(owner, about && ` · ${about}`) : about
}

/** Each conflict with its two values, either to be picked by whoever may. */
export const conflictChoices = (conflicts, picks, pick) =>
  conflicts.length === 0
    ? nothing
    : html`<div class="conflicts">
        <strong class="count">${counted(conflicts.length, 'conflict')}</strong>
        ${conflictModel(conflicts, picks).map(
          (conflict) => html`<fieldset data-conflict=${conflict.id}>
            <legend><strong>${conflict.name}</strong> ${conflict.what}</legend>
            <div class="sides">
              ${conflict.choices.map(
                (choice) => html`<label class="choice">
                  <span class="name">
                    <input
                      type="radio"
                      name=${conflict.id}
                      value=${choice.take}
                      .checked=${choice.picked}
                      ?disabled=${!choice.may}
                      @change=${() => pick(conflict.id, choice.take)}
                    />
                    <strong>${choice.name}</strong>
                  </span>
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
            ${conflict.warning ? html`<div class="warning" role="status">${conflict.warning}</div>` : nothing}
          </fieldset>`,
        )}
      </div>`

/**
 * A dialog that writes with its button, staying open to say why it could not: `body()` draws it,
 * `ready()` whether it may be used, and `write()` answers whether it was done. `draw` is given to
 * `start`, to draw it again.
 */
function writing(title, label, { start, body, ready, write }) {
  const content = document.createElement('div')
  let says = ''
  let busy = false
  const go = actionElement({
    kind: 'primary',
    label,
    onClick: async () => {
      busy = true
      draw()
      try {
        if (await write()) return box.close()
        says = ''
      } catch (error) {
        says = inWords(error).message
      }
      busy = false
      draw()
    },
  })
  const draw = () => {
    go.toggleAttribute('disabled', busy || !ready())
    render(html`${body()}${says ? html`<p role="alert">${says}</p>` : nothing}`, content)
  }
  const box = pageDialog(title, [content, go], 'crombolo-release-dialog', WORDS.cancel)
  start?.(draw, box)
  draw()
  return box
}

export function addWorkspaces(host, release) {
  const choosing = new Choosing({ draw: () => {}, into: release.key })
  writing(WORDS.addWorkspace, WORDS.add, {
    start: (draw) => {
      choosing.draw = draw
      choosing.load().catch(() => {})
    },
    body: () =>
      html`${choosing.list()}${choosing.settling()}${choosing.says ? html`<p role="alert">${choosing.says}</p>` : nothing}`,
    ready: () => choosing.ticked.size > 0,
    write: async () => {
      const asked = await choosing.asked(host)
      if (!asked) return false
      await releasesApi.add(release.key, asked)
      changed()
      return true
    },
  })
}

/** Puts a workspace in a release, from its own page. */
export async function addToRelease(host, workspace) {
  const { items, mayMake } = await releasesApi.list()
  const NEW = ''
  // A live site on the release before lets anyone make one, and says nothing of it.
  const choices = mayMake === false ? items : [...items, { key: NEW, name: WORDS.new }]
  let into = items[0]?.key ?? NEW
  let choosing
  let again = () => {}
  const choose = (key) => {
    into = key
    choosing = undefined
    if (into !== NEW) {
      choosing = new Choosing({ draw: again, into, ticked: [workspace.key] })
      choosing.check()
    }
    again()
  }
  writing(WORDS.addTo, WORDS.add, {
    start: (draw) => {
      again = draw
      choose(into)
    },
    body: () => html`<fieldset class="into">
        ${choices.map(
          (one) => html`<label>
            <input
              type="radio"
              name="release"
              value=${one.key}
              .checked=${one.key === into}
              @change=${() => choose(one.key)}
            />
            <strong>${one.name}</strong>
          </label>`,
        )}
      </fieldset>
      ${choosing?.settling() ?? nothing}`,
    ready: () => choices.length > 0,
    write: async () => {
      if (into === NEW) {
        showReleases({ making: true, workspace: workspace.key })
        return true
      }
      const asked = await choosing.asked(host)
      if (!asked) return false
      await releasesApi.add(into, asked)
      changed()
      return true
    },
  })
}

export function settleRelease(release) {
  let picks = {}
  let again = () => {}
  writing(WORDS.settle, WORDS.settle, {
    start: (draw) => {
      again = draw
    },
    body: () =>
      conflictChoices(release.conflicts, picks, (id, take) => {
        picks = { ...picks, [id]: take }
        again()
      }),
    ready: () => canSettle(release.conflicts) && Object.keys(picks).length > 0,
    write: async () => {
      await releasesApi.settle(release.key, picks)
      changed()
      return true
    },
  })
}

/** What all of its workspaces do, as one publish does it, and the addresses that go. */
async function together(release) {
  const keys = release.workspaces.flatMap((member) => (member.key ? [member.key] : []))
  const [plans, diffs, tried] = await Promise.all([
    Promise.all(keys.map(planOf)),
    Promise.all(keys.map((key) => workspacesApi.diff(key).catch(() => ({})))),
    releasesApi.tryOut(release.key),
  ])
  const routes = diffs.flatMap((diff) => diff.routes ?? [])
  return {
    plan: plansTogether(plans),
    files: diffs.flatMap((diff) => diff.files ?? []),
    routes,
    asks: toTick([...plans, tried], routes),
    says: tried.warnings ?? [],
  }
}

const worded = async (write) => {
  try {
    await write
  } catch (error) {
    throw inWords(error)
  }
  changed()
}

export async function publishRelease(release) {
  const { plan, files, routes, asks, says } = await together(release)
  const holds = counted(release.workspaces.length, 'workspace')
  const chosen = await askPublish(release.name, plan, files, routes, { holds, asks, says })
  if (!chosen) return
  await worded(
    chosen.at
      ? releasesApi.schedule(release.key, chosen.at, chosen.accept)
      : releasesApi.publish(release.key, chosen.accept),
  )
}

/** Gives it a time, or another one. */
export async function scheduleRelease(release) {
  const again = release.state !== 'ready'
  const timed = ['scheduled', 'cannot-publish'].includes(release.state)
  const { routes, asks } = await together(release)
  const lost = timed ? [] : lostRoutes(routes)
  const chosen = await askTime(
    again ? WORDS.change : `${WORDS.schedule} ${release.name}?`,
    again && release.goLive ? inputsOf(release.goLive.at) : { date: '', time: '' },
    (picked, change) =>
      html`${again ? nothing : html`<p>${releaseHolds(release)}</p>`}${lostContent(lost)}${asks.content(change)}${timeInputs(picked, change)}`,
    () => ({ label: again ? 'Save' : WORDS.schedule, timed: true, waits: asks.waits() }),
  )
  if (!chosen?.at) return
  await worded(
    releasesApi.schedule(release.key, chosen.at, [
      ...lost.map((route) => route.accept),
      ...asks.accept(),
    ]),
  )
}

export const unscheduleRelease = (release) => worded(releasesApi.unschedule(release.key))

export async function takeOut(host, release, member) {
  const asks = takeOutAsks(release, member)
  if (asks && !(await ask(host, asks))) return
  await worded(releasesApi.takeOut(release.key, member.key))
}

export async function deleteRelease(host, release) {
  const yes = await ask(host, {
    headline: `Delete ${release.name}?`,
    confirmLabel: WORDS.delete,
  })
  if (!yes) return false
  await worded(releasesApi.delete(release.key))
  return true
}
