/**
 * Undoing a published workspace from its page (story 833): what becomes of each thing, what
 * covers it and what is in the way, then the undo itself. docs/changes.md, "Reverting".
 */
import { callerOf } from './api.js'
import { undoDialog } from './change-undo-model.js'
import { actionElement } from './dialog-actions.js'
import { pageDialog } from './dialog-styles.js'

const changes = callerOf('changes')

const textIn = (tag, text) => {
  const made = document.createElement(tag)
  made.textContent = text
  return made
}

const listOf = (rows) => {
  const list = document.createElement('ul')
  list.className = 'rows'
  for (const row of rows) {
    const item = document.createElement('li')
    item.append(textIn('span', row.name), textIn('span', row.says))
    list.append(item)
  }
  return list
}

/** Asks, and undoes it: the server's answer, or undefined where it was left as it is. */
export async function undoPublished(id, name) {
  const path = `/${encodeURIComponent(id)}/revert`
  const preview = await changes(path)
  const model = undoDialog(
    name,
    preview,
    preview.mayChoose ? await changes(`${path}?inWorkspace=true`) : undefined,
  )
  return new Promise((resolve) => {
    let done
    const problem = document.createElement('p')
    problem.setAttribute('role', 'alert')
    problem.hidden = true
    const buttons = model.actions.map((action) =>
      actionElement({
        kind: action.kind,
        label: action.label,
        onClick: async () => {
          for (const button of buttons) button.setAttribute('disabled', '')
          problem.hidden = true
          try {
            done = await changes(path, { method: 'POST', body: action.body })
            box.close()
          } catch (error) {
            problem.textContent = [error.message, ...(error.body?.refusals ?? [])].join(' ')
            problem.hidden = false
            for (const button of buttons) button.removeAttribute('disabled')
          }
        },
      }),
    )
    const box = pageDialog(
      model.title,
      [
        ...model.lines.map((line) => textIn('p', line)),
        ...(model.rows.length > 0 ? [listOf(model.rows)] : []),
        ...(model.notBack ? [textIn('p', model.notBack.line), listOf(model.notBack.rows)] : []),
        problem,
        ...buttons,
      ],
      'crombolo-undo-dialog',
      model.close,
    )
    box.addEventListener('close', () => resolve(done))
  })
}
