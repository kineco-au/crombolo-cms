/**
 * Story 1121: once, at the first sign-in after the upgrade, where the drafts someone had in Main
 * are now. Closing it, or opening one, is having been told.
 */
import { actionElement } from './dialog-actions.js'
import { useDialogStyles } from './dialog-styles.js'
import { MOVED_WORDS } from './workspace-bar-model.js'
import { switchWorkspace } from './workspace-choosing.js'
import { workspacesApi } from './workspace-client.js'
import { showWorkspace } from './workspaces-state.js'

export async function sayDraftsMoved() {
  const { workspaces = [] } = await workspacesApi.moved().catch(() => ({}))
  if (workspaces.length === 0) return
  useDialogStyles()
  const box = document.createElement('dialog')
  box.className = 'crombolo-dialog crombolo-moved-dialog'
  box.setAttribute('aria-label', MOVED_WORDS.title)
  const layout = document.createElement('uui-dialog-layout')
  layout.headline = MOVED_WORDS.title
  const list = document.createElement('ul')
  for (const { key, name, ...holds } of workspaces) {
    const row = document.createElement('li')
    const said = document.createElement('div')
    const title = document.createElement('strong')
    title.textContent = name
    const what = document.createElement('span')
    what.textContent = MOVED_WORDS.holds(holds)
    said.append(title, what)
    const open = document.createElement('button')
    open.type = 'button'
    open.textContent = MOVED_WORDS.open
    open.setAttribute('aria-label', `${MOVED_WORDS.open} ${name}`)
    open.addEventListener('click', () => {
      box.close()
      switchWorkspace(key, { reopen: false }).then(
        () => showWorkspace(key),
        () => {},
      )
    })
    row.append(said, open)
    list.append(row)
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
