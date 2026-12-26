/**
 * Story 788: publishing a workspace now or at a time, asked in one dialog; its time changed or
 * taken off; and the time, with what is in its way, on its screen (`crombolo-workspace-go-live`).
 */
import { css, html, LitElement, nothing, render } from '@umbraco-cms/backoffice/external/lit'
import { actionElement } from './dialog-actions.js'
import { pageDialog } from './dialog-styles.js'
import { personOf } from './person.js'
import { lostContent } from './route-changes.js'
import { lostRoutes } from './routes-model.js'
import { publishLine } from './workspace-bar-model.js'
import { switchWorkspace } from './workspace-choosing.js'
import { heldIn, tabWorkspace, workspacesApi } from './workspace-client.js'
import {
  goLiveModel,
  goLiveTag,
  inputsOf,
  pickedTime,
  GO_LIVE_WORDS as WORDS,
  zoneWords,
} from './workspace-go-live-model.js'
import { readMarks } from './workspace-marks.js'
import { refusalOf } from './workspace-request-model.js'
import { workspacesChanged } from './workspaces-state.js'

const changed = () => {
  workspacesChanged()
  readMarks()
}

/** What went wrong, in words, with each thing in the way. */
export const inWords = (error) => {
  const { says, items } = refusalOf(error)
  return new Error(
    [...new Set([says, ...items, ...(error.body?.refusals ?? [])])].filter(Boolean).join(' '),
  )
}

export const timeInputs = (picked, change) => html`<div class="when">
  <input type="date" aria-label=${WORDS.date} .value=${picked.date} @input=${(event) => change({ date: event.currentTarget.value })} />
  <input type="time" aria-label=${WORDS.time} .value=${picked.time} @input=${(event) => change({ time: event.currentTarget.value })} />
  <span>${zoneWords()}</span>
</div>`

/**
 * A dialog that asks for a time: `body(picked, change)` draws it, and `action(picked)` says its
 * button's words and whether it takes a time. Answers what was picked, or undefined.
 */
export function askTime(title, picked, body, action) {
  return new Promise((resolve) => {
    let answer
    const content = document.createElement('div')
    const go = actionElement({
      kind: 'primary',
      label: action(picked).label,
      onClick: () => {
        const at = action(picked).timed ? pickedTime(picked) : undefined
        if (at && new Date(at).getTime() <= Date.now()) return draw({ says: WORDS.past })
        answer = { at }
        box.close()
      },
    })
    const draw = (more) => {
      Object.assign(picked, { says: '' }, more)
      const { label, timed } = action(picked)
      go.setAttribute('label', label)
      go.toggleAttribute('disabled', timed && !pickedTime(picked))
      render(
        html`${body(picked, draw)}${picked.says ? html`<p role="alert">${picked.says}</p>` : nothing}`,
        content,
      )
    }
    const box = pageDialog(title, [content, go], 'crombolo-go-live-dialog', WORDS.cancel)
    box.addEventListener('close', () => resolve(answer))
    draw({})
  })
}

/**
 * "Publish <workspace>?": what it does, and whether it goes live now or at a time. Answers
 * `{ at, accept }`, `accept` being the addresses that go; undefined where they did not go on.
 * `holds` is said before what it does, for a release (story 790).
 */
export async function askPublish(name, plan, files = [], routes = [], holds = '') {
  const lost = lostRoutes(routes)
  const line = [holds, publishLine(plan, files)].filter(Boolean).join(' · ')
  const chosen = await askTime(
    `Publish ${name}?`,
    { when: 'now', date: '', time: '' },
    (picked, change) => html`${line ? html`<p>${line}</p>` : nothing}${lostContent(lost)}
      <fieldset>
        <legend>${WORDS.legend}</legend>
        <label>
          <input type="radio" name="go-live" .checked=${picked.when === 'now'} @change=${() => change({ when: 'now' })} />
          ${WORDS.now}
        </label>
        <label>
          <input type="radio" name="go-live" .checked=${picked.when === 'time'} @change=${() => change({ when: 'time' })} />
          ${WORDS.atTime}
        </label>
        ${picked.when === 'time' ? timeInputs(picked, change) : nothing}
      </fieldset>`,
    (picked) =>
      picked.when === 'time'
        ? { label: WORDS.schedule, timed: true }
        : { label: WORDS.publish, timed: false },
  )
  return chosen && { ...chosen, accept: lost.map((route) => route.accept) }
}

/** Gives it another time; answers whether it was given one. */
export async function changeTime(workspace) {
  const chosen = await askTime(WORDS.change, inputsOf(workspace.goLive.at), timeInputs, () => ({
    label: WORDS.save,
    timed: true,
  }))
  if (!chosen?.at) return false
  await workspacesApi.schedule(workspace.key, chosen.at).catch((error) => {
    throw inWords(error)
  })
  changed()
  return true
}

export async function unschedule(workspace) {
  await workspacesApi.unschedule(workspace.key).catch((error) => {
    throw inWords(error)
  })
  changed()
}

/**
 * Publishes one that is approved, or was not published at its time, now or at a time: it is
 * read only, so what is in its way is said and nothing is settled here.
 */
export async function publishReady(workspace) {
  const [diff, plan] = await Promise.all([
    workspacesApi.diff(workspace.key).catch(() => ({})),
    workspacesApi.plan(workspace.key).catch(() => ({})),
  ])
  const chosen = await askPublish(workspace.name, plan, diff.files, diff.routes)
  if (!chosen) return false
  try {
    if (chosen.at) await workspacesApi.schedule(workspace.key, chosen.at, chosen.accept)
    else await workspacesApi.merge(workspace.key, chosen.accept)
  } catch (error) {
    throw inWords(error)
  }
  if (!chosen.at && tabWorkspace()?.key === workspace.key)
    await switchWorkspace(null, { force: true, reopen: false }).catch(() => {})
  changed()
  return true
}

/** Story 789: its conflicts with one scheduled before it asked again, at the time it has. */
async function settle(workspace) {
  await workspacesApi.schedule(workspace.key, workspace.goLive.at).catch((error) => {
    throw inWords(error)
  })
  changed()
  return true
}

/** One of `goLiveButtons`, done. */
export const goLiveAction = (action, workspace) =>
  action === 'publish'
    ? publishReady(workspace)
    : action === 'settle'
      ? settle(workspace)
      : action === 'change-time'
        ? changeTime(workspace)
        : unschedule(workspace)

/** Its tag, on its screen and in the lists. */
export const goLiveTagged = (goLive) => {
  const tag = goLiveTag(goLive)
  return tag
    ? html`<span
        style=${`padding:3px 12px;border-radius:999px;font-size:13px;font-weight:700;white-space:nowrap;background:${tag.background};color:${tag.color}`}
        >${tag.says}</span
      >`
    : nothing
}

export class CromboloWorkspaceGoLive extends LitElement {
  static properties = {
    workspace: { attribute: false },
    _changes: { state: true },
  }

  willUpdate(changedNow) {
    if (changedNow.has('workspace')) this.#load()
  }

  async #load() {
    const { key } = this.workspace
    const changes = await heldIn(key)
    if (this.workspace.key === key) this._changes = changes
  }

  render() {
    if (!this.workspace?.goLive || this._changes === undefined) return nothing
    const shown = goLiveModel(this.workspace.goLive, this._changes)
    return html`${shown.line ? html`<div>${shown.line}</div>` : nothing}
      ${shown.warning ? html`<div class="warning" role="status">${shown.warning}</div>` : nothing}
      ${shown.failed ? html`<div class="failed" role="status">${shown.failed}</div>` : nothing}
      <div class="by">Scheduled by ${personOf(shown.by, ` · ${shown.changes}`)}</div>`
  }

  static styles = css`
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-3);
    }
    .by {
      color: var(--uui-color-text-alt);
    }
    .warning,
    .failed {
      padding: var(--uui-size-space-3) var(--uui-size-space-4);
      border-radius: 8px;
      background: #fdf1d6;
      color: #5c4600;
    }
    .failed {
      background: #fbe3e0;
      color: #7a1f14;
    }
  `
}

if (!customElements.get('crombolo-workspace-go-live'))
  customElements.define('crombolo-workspace-go-live', CromboloWorkspaceGoLive)
