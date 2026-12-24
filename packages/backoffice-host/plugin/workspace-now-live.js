/**
 * Story 793: once, in a workspace open at the upgrade, the pages that go live with it now
 * though nobody published them there. *OK* says it for everyone in the workspace.
 */
import { actionElement } from './dialog-actions.js'
import { useDialogStyles } from './dialog-styles.js'
import { LIVE_WORDS } from './workspace-bar-model.js'
import { tabWorkspace, workspacesApi } from './workspace-client.js'
import { WORKSPACE_CHOSEN } from './workspace-contract.js'

let showing

async function say() {
  const workspace = tabWorkspace()
  if (!workspace || showing === workspace.key) return
  showing = workspace.key
  const { pages = [] } = await workspacesApi.nowLive(workspace.key).catch(() => ({}))
  if (pages.length === 0 || tabWorkspace()?.key !== workspace.key) return
  useDialogStyles()
  const title = LIVE_WORDS.nowLive(pages.length, workspace.name)
  const box = document.createElement('dialog')
  box.className = 'crombolo-dialog crombolo-now-live'
  box.setAttribute('aria-label', title)
  const layout = document.createElement('uui-dialog-layout')
  layout.headline = title
  const names = document.createElement('p')
  names.textContent = pages.map((p) => p.name).join(' · ')
  layout.append(
    names,
    actionElement({
      kind: 'primary',
      label: LIVE_WORDS.ok,
      onClick: () => {
        workspacesApi.saidNowLive(workspace.key).catch(() => {})
        box.close()
      },
    }),
  )
  box.append(layout)
  box.addEventListener('close', () => box.remove())
  document.body.append(box)
  box.showModal()
}

/** Says it in the workspace the tab is in, and in each it is switched to. */
export function installNowLive() {
  window.addEventListener(WORKSPACE_CHOSEN, () => {
    showing = undefined
    void say()
  })
  void say()
}
