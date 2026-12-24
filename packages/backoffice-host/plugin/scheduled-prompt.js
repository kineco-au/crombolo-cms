/**
 * Story 789: a change in the way of a scheduled workspace is asked about before it is made, and
 * a workspace's conflicts with one scheduled before it are settled, wherever in the back office
 * it was asked for: every request the server refuses for it comes through here.
 */
import { html, nothing, render } from '@umbraco-cms/backoffice/external/lit'
import { actionElement } from './dialog-actions.js'
import { pageDialog } from './dialog-styles.js'
import { releasesApi } from './releases-client.js'
import {
  askingFetch,
  changeModel,
  settleModel,
  theseWords,
  SCHEDULED_PROMPT_WORDS as WORDS,
} from './scheduled-prompt-model.js'
import { workspacesApi } from './workspace-client.js'
import { longMoment } from './workspace-go-live-model.js'

/** A dialog drawn with `body`, whose button answers `answer()`; undefined where it is cancelled. */
const asked = (title, body, label, answer) =>
  new Promise((resolve) => {
    let given
    const content = document.createElement('div')
    render(body, content)
    const go = actionElement({
      kind: 'primary',
      label,
      onClick: () => {
        given = answer(content)
        box.close()
      },
    })
    const box = pageDialog(title, [content, go], 'crombolo-scheduled-dialog', WORDS.cancel)
    box.addEventListener('close', () => resolve(given))
  })

const askChange = (changes, publishing) => {
  const model = changeModel(changes, publishing)
  return asked(
    model.title,
    model.lines.map((line) => html`<p>${line}</p>`),
    model.go,
    () => true,
  )
}

const pagesLive = async (key) => {
  const plan = key ? await workspacesApi.plan(key).catch(() => undefined) : undefined
  const pages = (plan?.pages ?? []).filter((page) => page.publish).length
  return pages > 0 ? `${pages} page${pages === 1 ? '' : 's'}` : ''
}

const nameOf = (key, release) =>
  (release ? releasesApi : workspacesApi).view(key).then(
    (view) => view.name,
    () => '',
  )

const askWorkspace = async ({ key, at, release }, changes) => {
  const [name, pages] = await Promise.all([
    key ? nameOf(key, release) : '',
    at || release ? '' : pagesLive(key),
  ])
  const row = at ? [WORDS.goesLive, longMoment(at)] : [WORDS.goLive, pages]
  return asked(
    `${at ? 'Schedule' : 'Publish'} ${name || 'workspaces'}?`,
    html`${row[1] ? html`<div class="row"><span>${row[0]}</span><span>${row[1]}</span></div>` : nothing}
      <div class="warning" role="status">
        ${changes.map((change) => html`<div>${theseWords(change)}</div>`)}
      </div>`,
    at ? WORDS.scheduleAnyway : WORDS.publish,
    () => true,
  )
}

const askSettle = async ({ key, at, release }, conflicts) => {
  const model = settleModel(conflicts, { name: await nameOf(key, release), at })
  return asked(
    model.title,
    model.conflicts.map(
      (conflict) => html`<fieldset data-conflict=${conflict.id}>
        <legend><strong>${conflict.name}</strong> ${conflict.what}</legend>
        ${conflict.choices.map(
          (choice) => html`<label class="choice">
            <span class="name">
              <input
                type="radio"
                name=${conflict.id}
                value=${choice.take}
                ?checked=${choice.take === 'mine'}
              />
              <strong>${choice.name}</strong>
            </span>
            <span class="when">${choice.when}</span>
            ${
              choice.value
                ? conflict.file
                  ? html`<pre>${choice.value}</pre>`
                  : html`<span class="value">${choice.value}</span>`
                : nothing
            }
          </label>`,
        )}
      </fieldset>`,
    ),
    WORDS.schedule,
    (content) =>
      Object.fromEntries(
        [...content.querySelectorAll('fieldset')].map((set) => [
          set.dataset.conflict,
          set.querySelector('input:checked').value,
        ]),
      ),
  )
}

/** Puts the question on every request the back office sends; once. */
export function installScheduledPrompt() {
  if (window.fetch.asksScheduled) return
  const send = window.fetch.bind(window)
  window.fetch = Object.assign(
    askingFetch({
      send,
      askChange,
      askWorkspace,
      askSettle,
      settled: () => new Promise((resolve) => setTimeout(resolve, 1500)),
    }),
    { asksScheduled: true },
  )
}
