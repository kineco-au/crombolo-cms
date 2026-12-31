/** Story 1149: asks before a change is discarded, naming all it holds. */
import { PAGE_WORDS } from './change-page-model.js'
import { actionElement } from './dialog-actions.js'
import { pageDialog } from './dialog-styles.js'

const textIn = (tag, text) => {
  const made = document.createElement(tag)
  made.textContent = text
  return made
}

/** Whether it was discarded. */
export function discardChange(name, items, discard) {
  return new Promise((resolve) => {
    let done = false
    const list = document.createElement('ul')
    list.className = 'rows'
    for (const item of items) {
      const row = document.createElement('li')
      row.append(textIn('span', item.name), textIn('span', item.tag.says))
      list.append(row)
    }
    const problem = textIn('p', '')
    problem.setAttribute('role', 'alert')
    problem.hidden = true
    const button = actionElement({
      kind: 'danger',
      label: PAGE_WORDS.discard,
      onClick: async () => {
        button.setAttribute('disabled', '')
        problem.hidden = true
        try {
          await discard()
          done = true
          box.close()
        } catch (error) {
          problem.textContent = error.message
          problem.hidden = false
          button.removeAttribute('disabled')
        }
      },
    })
    const box = pageDialog(
      `Discard ${name}?`,
      [list, problem, button],
      'crombolo-undo-dialog',
      'Cancel',
    )
    box.addEventListener('close', () => resolve(done))
  })
}
