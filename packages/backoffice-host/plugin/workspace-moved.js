/**
 * Stories 1121 and 1122: once, at the first sign-in after the upgrade, where the drafts someone had
 * in Main are now, and the times their pages had. Closing it, or opening one, is having been told.
 */
import { actionElement } from './dialog-actions.js'
import { useDialogStyles } from './dialog-styles.js'
import { MOVED_WORDS } from './workspace-bar-model.js'
import { switchWorkspace } from './workspace-choosing.js'
import { workspacesApi } from './workspace-client.js'
import { showChanges, showWorkspace } from './workspaces-state.js'

/** One row: what it is, a line on it, and the button that goes there. */
function rowElement({ title, says, action, label }, onClick) {
  const row = document.createElement('li')
  const said = document.createElement('div')
  const strong = document.createElement('strong')
  strong.textContent = title
  const what = document.createElement('span')
  what.textContent = says
  said.append(strong, what)
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = action
  button.setAttribute('aria-label', label)
  button.addEventListener('click', onClick)
  row.append(said, button)
  return row
}

export async function sayDraftsMoved() {
  const { workspaces = [], scheduled = 0 } = await workspacesApi.moved().catch(() => ({}))
  if (workspaces.length + scheduled === 0) return
  const headline = workspaces.length > 0 ? MOVED_WORDS.title : MOVED_WORDS.timesOnly
  useDialogStyles()
  const box = document.createElement('dialog')
  box.className = 'crombolo-dialog crombolo-moved-dialog'
  box.setAttribute('aria-label', headline)
  const layout = document.createElement('uui-dialog-layout')
  layout.headline = headline
  const list = document.createElement('ul')
  for (const { key, name, ...holds } of workspaces)
    list.append(
      rowElement(
        {
          title: name,
          says: MOVED_WORDS.holds(holds),
          action: MOVED_WORDS.open,
          label: `${MOVED_WORDS.open} ${name}`,
        },
        () => {
          box.close()
          switchWorkspace(key, { reopen: false }).then(
            () => showWorkspace(key),
            () => {},
          )
        },
      ),
    )
  if (scheduled > 0) {
    const title = MOVED_WORDS.scheduled(scheduled)
    list.append(
      rowElement(
        {
          title,
          says: MOVED_WORDS.fromTimes,
          action: MOVED_WORDS.show,
          label: `${MOVED_WORDS.show} ${title}`,
        },
        () => {
          box.close()
          showChanges()
        },
      ),
    )
  }
  layout.append(
    list,
    actionElement({ kind: 'primary', label: MOVED_WORDS.close, onClick: () => box.close() }),
  )
  box.append(layout)
  box.addEventListener('close', () => {
    workspacesApi.saidMoved().catch(() => {})
    box.remove()
  })
  document.body.append(box)
  box.showModal()
}
