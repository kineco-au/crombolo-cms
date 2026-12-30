/**
 * Story 789: a change in Main in the way of a scheduled workspace is asked about before it is
 * made, wherever in the back office it was asked for: every request the server refuses for it
 * comes through here. A workspace or a release in the way is asked about in *Scheduling*.
 */
import { html, render } from '@umbraco-cms/backoffice/external/lit'
import { actionElement } from './dialog-actions.js'
import { pageDialog } from './dialog-styles.js'
import {
  askingFetch,
  changeModel,
  SCHEDULED_PROMPT_WORDS as WORDS,
} from './scheduled-prompt-model.js'

/** A dialog drawn with `body`, answering whether its button was pressed. */
const asked = (title, body, label) =>
  new Promise((resolve) => {
    let given = false
    const content = document.createElement('div')
    render(body, content)
    const go = actionElement({
      kind: 'primary',
      label,
      onClick: () => {
        given = true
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
      settled: () => new Promise((resolve) => setTimeout(resolve, 1500)),
    }),
    { asksScheduled: true },
  )
}
