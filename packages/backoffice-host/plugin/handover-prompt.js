/**
 * Story 682 (artboard 21): a save in the user or group editors that takes rights from someone
 * who owns open workspaces lists them, and asks who takes them all over, found among the
 * people who could make every change in them. Reassign workspaces saves the change with them
 * handed over; Cancel saves nothing. Registered by `workspaces.js`.
 */

import { actionElement } from './dialog-actions.js'
import { useDialogStyles } from './dialog-styles.js'
import { HANDOVER_WORDS, handoverPrompt, peopleFound, rowsOf } from './handover-prompt-model.js'

/** The prompt for one owner: resolves to the new owner's key, or undefined when cancelled. */
export function askForNewOwner(stranded, doc = document) {
  const title = HANDOVER_WORDS.title(stranded.owner.name)
  return new Promise((resolve) => {
    useDialogStyles()
    const box = doc.createElement('dialog')
    box.className = 'crombolo-dialog crombolo-handover-dialog'
    box.setAttribute('aria-label', title)
    const layout = doc.createElement('uui-dialog-layout')
    layout.headline = title
    const list = doc.createElement('ul')
    list.className = 'workspaces'
    for (const row of rowsOf(stranded)) {
      const item = doc.createElement('li')
      const name = doc.createElement('strong')
      name.textContent = row.name
      const state = doc.createElement('span')
      state.textContent = row.state
      item.append(name, state)
      list.append(item)
    }
    const label = doc.createElement('label')
    const span = doc.createElement('span')
    span.textContent = HANDOVER_WORDS.newOwner
    const input = doc.createElement('input')
    input.type = 'search'
    input.placeholder = HANDOVER_WORDS.search
    input.autocomplete = 'off'
    input.setAttribute('role', 'combobox')
    input.setAttribute('aria-expanded', 'false')
    input.setAttribute('aria-controls', 'crombolo-handover-people')
    label.append(span, input)
    const people = doc.createElement('div')
    people.id = 'crombolo-handover-people'
    people.setAttribute('role', 'listbox')
    people.setAttribute('aria-label', 'People')
    people.hidden = true
    let chosen
    let answered = false
    const done = (key) => {
      if (answered) return
      answered = true
      box.close()
      box.remove()
      resolve(key)
    }
    const reassign = actionElement({
      kind: 'primary',
      label: HANDOVER_WORDS.reassign,
      disabled: true,
      onClick: () => chosen && done(chosen.key),
    })
    const show = () => {
      const found = chosen ? [] : peopleFound(stranded.candidates, input.value)
      people.replaceChildren(
        ...found.map((person) => {
          const option = doc.createElement('button')
          option.type = 'button'
          option.setAttribute('role', 'option')
          option.setAttribute('aria-selected', 'false')
          option.textContent = person.name
          option.addEventListener('click', () => {
            chosen = person
            input.value = person.name
            reassign.disabled = false
            show()
          })
          return option
        }),
      )
      people.hidden = found.length === 0
      input.setAttribute('aria-expanded', String(found.length > 0))
    }
    input.addEventListener('input', () => {
      chosen = undefined
      reassign.disabled = true
      show()
    })
    const cancel = actionElement({
      kind: 'secondary',
      label: HANDOVER_WORDS.cancel,
      onClick: () => done(undefined),
    })
    layout.append(list, label, people, cancel, reassign)
    box.append(layout)
    box.addEventListener('cancel', () => done(undefined))
    doc.body.append(box)
    box.showModal()
    input.focus()
  })
}

/** Installs the prompt on the Management API's client. */
export function installHandoverPrompt(client) {
  const prompt = handoverPrompt({ ask: askForNewOwner, send: (request) => fetch(request) })
  client.interceptors.request.use(prompt.onRequest)
  client.interceptors.response.use(prompt.onResponse)
  return prompt
}
