/**
 * Story 841: a tab whose workspace was published, deleted or is no longer the person's to open
 * goes to Main, at the same address, and says so until the message is closed. It goes by loading
 * the page again, so nothing begun in the workspace is ever sent to Main. With something unsaved
 * on screen it says so and stays. What it decides is in `workspace-gone-model.js`; installed by
 * `workspaces.js`. docs/workspaces.md, "A tab whose workspace has gone".
 */
import { UmbContextConsumerController } from '@umbraco-cms/backoffice/context-api'
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import {
  UMB_DISCARD_CHANGES_MODAL,
  UMB_MODAL_MANAGER_CONTEXT,
  umbOpenModal,
} from '@umbraco-cms/backoffice/modal'
import { UMB_NOTIFICATION_CONTEXT } from '@umbraco-cms/backoffice/notification'
import { UMB_PREVIEW_CONTEXT } from '@umbraco-cms/backoffice/preview'
import { managementUrl, onWorkspaceRefused, WORKSPACE_HEADER } from './api.js'
import { actionButton } from './dialog-actions.js'
import { backOfficeBase, below, currentSide } from './sides.js'
import { hasUnsaved, leaveWithoutAsking } from './sign-in/leaving.js'
import { currentWorkspace, workspaceCallsDone, workspacesApi } from './workspace-client.js'
import { CHOSEN_KEY, WORKSPACE_CHOSEN, writeStored } from './workspace-contract.js'
import {
  afterRefusal,
  GO_TO_MAIN,
  goneLine,
  itemAt,
  keepGone,
  keptGone,
  saysWhatIsUnsaved,
} from './workspace-gone-model.js'

export class CromboloWorkspaceGoneElement extends LitElement {
  static properties = { data: { attribute: false } }

  render() {
    if (!this.data) return nothing
    return html`<uui-toast-notification-layout>
      <span>${this.data.message}</span>
      ${
        this.data.go
          ? actionButton({ kind: 'primary', label: GO_TO_MAIN, onClick: this.data.go })
          : nothing
      }
    </uui-toast-notification-layout>`
  }

  static styles = css`
    span {
      overflow-wrap: anywhere;
    }
  `
}

if (!customElements.get('crombolo-workspace-gone'))
  customElements.define('crombolo-workspace-gone', CromboloWorkspaceGoneElement)

const TYPED_INTO = 'input, textarea, [contenteditable], .native-edit-context'

const later = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const inPreview = () => /^preview\/?$/.test(below(location.pathname, backOfficeBase()) ?? '')

let host
let workspaceOnly = false
let notifications
let modals = []
let waiting
let shown
let leaving = false

let typedAt

/** The screens with files beside them do not say what is unsaved, so what is typed there counts. */
const noteTyping = (event) => {
  const [at] = event.composedPath()
  if (event.type !== 'keydown' || at?.matches?.(TYPED_INTO)) typedAt = location.pathname
}

/** Whether something on screen would be lost: unsaved changes, or a dialog still open. */
const held = () =>
  hasUnsaved() ||
  modals.length > 0 ||
  (typedAt === location.pathname && !saysWhatIsUnsaved(location.pathname))

/** Shows the message, in place of any before it. */
function say(gone, isHeld = false) {
  if (!notifications) {
    waiting = () => say(gone, isHeld)
    return
  }
  const message = goneLine({ ...gone, held: isHeld, workspaceOnly })
  if (shown?.message === message) return
  const before = shown
  const toast = notifications.stay('warning', {
    elementName: 'crombolo-workspace-gone',
    data: { message, ...(isHeld ? { go: () => goToMain(gone) } : {}) },
  })
  const mine = { message, toast, held: isHeld }
  shown = mine
  before?.toast.close()
  toast.onClose().then(() => {
    if (shown !== mine) return
    shown = undefined
    keepGone(undefined)
  })
}

/** Loads Main in place of the workspace: this address, or its section where Main has no such item. */
async function leave(gone, { asked = false } = {}) {
  const item = itemAt(location.pathname)
  const missing =
    item &&
    (await fetch(managementUrl(item.read), { credentials: 'include' }).then(
      (answer) => answer.status === 404,
      () => false,
    ))
  // Something may have been typed while Main was asked.
  if (!asked && held()) {
    say(gone, true)
    return false
  }
  leaving = true
  // Kept until the page goes: whatever it still sends names the workspace, and is refused.
  window.addEventListener(
    'pagehide',
    () => {
      keepGone(gone)
      writeStored(CHOSEN_KEY, undefined)
    },
    { once: true },
  )
  if (missing) location.replace(item.section)
  else location.reload()
  return true
}

async function goToMain(gone) {
  if (held()) {
    const left = await umbOpenModal(host, UMB_DISCARD_CHANGES_MODAL).then(
      () => true,
      () => false,
    )
    if (!left) return
    leaveWithoutAsking()
  }
  await leave(gone, { asked: true })
}

let looking

/** A call sent in a workspace was refused as if it had gone. Resolves once that is dealt with. */
async function refused(key) {
  if (inPreview() || currentSide() === 'live') return
  looking ??= afterRefusal(key, {
    current: currentWorkspace,
    standing: async (of) => (await workspacesApi.standing(of)).state,
    closing: workspaceCallsDone,
    held,
  })
    .then(async (next) => {
      if (next?.does === 'leave') await leave(next.gone)
      else if (next) say(next.gone, true)
    })
    .finally(() => {
      looking = undefined
    })
  await looking
  // The page is going: the refusal is not shown on the way.
  if (leaving) await later(10_000)
}

/** For the Management API's client: looks at a refusal before anything shows it. */
export const watchRefusals = async (response, request) => {
  const key = request?.headers?.get(WORKSPACE_HEADER)
  if (key && (response?.status === 404 || response?.status === 409)) await refused(key)
  return response
}

/**
 * The preview's framed page, each time one opens: once the workspace it shows has gone, the
 * preview is Main's, and a page Main does not have opens Content.
 */
async function watchPreview(names) {
  const preview = await host.getContext(UMB_PREVIEW_CONTEXT).catch(() => undefined)
  let frame
  for (let i = 0; i < 100 && preview && !frame; i++) {
    frame = preview.getIFrameWrapper()?.querySelector('iframe')
    if (!frame) await later(100)
  }
  if (!frame) return
  const look = async () => {
    const { state, key, name } = await workspacesApi.previewed().catch(() => ({ state: 'open' }))
    if (state === 'open') return
    const gone = { state, name: names.get(key) ?? name }
    const id = new URLSearchParams(location.search).get('id')
    // Asked for in Main, which leaves the workspace's preview.
    const entered = await fetch(managementUrl(`/document/${id}/preview-url`), {
      credentials: 'include',
    }).catch(() => undefined)
    // Null where the frame shows another site, which is left as it is.
    const page = frame.contentDocument?.location
    const there =
      entered?.ok && (!page || (await fetch(page.href, { credentials: 'include' })).status !== 404)
    keepGone(gone)
    if (!there) return location.replace(`${backOfficeBase()}section/content`)
    page?.reload()
    say(gone)
  }
  frame.addEventListener('load', look)
  const open = frame.contentDocument
  if (open?.readyState === 'complete' && open.URL !== 'about:blank') await look()
}

/**
 * Asked before the back office's first call is sent: whether the tab may go on. False where it
 * is being loaded again in Main.
 */
export async function startsInWorkspace(mine, forHost) {
  host = forHost
  workspaceOnly = mine.mainWorkspaceOnly === true
  onWorkspaceRefused(refused)
  const here = currentSide() === 'live' ? null : currentWorkspace()
  const chosen = here?.key === 'main' ? null : here
  const state = chosen
    ? await workspacesApi.standing(chosen.key).then(
        (answer) => answer.state,
        () => 'open',
      )
    : 'open'
  if (state !== 'open' && !inPreview()) {
    if (await leave({ ...chosen, state })) return false
  } else if (state !== 'open') writeStored(CHOSEN_KEY, undefined)
  if (inPreview()) void watchPreview(new Map(chosen ? [[chosen.key, chosen.name]] : []))
  return true
}

/** The message, once the back office can show one, and its end where a workspace is chosen. */
export function installWorkspaceGone() {
  for (const type of ['input', 'change', 'drop', 'keydown'])
    window.addEventListener(type, noteTyping, { capture: true })
  new UmbContextConsumerController(host, UMB_MODAL_MANAGER_CONTEXT, (manager) => {
    manager?.modals.subscribe((open) => {
      modals = open
    })
  })
  new UmbContextConsumerController(host, UMB_NOTIFICATION_CONTEXT, (context) => {
    if (!context || notifications) return
    notifications = context
    const kept = keptGone()
    if (waiting) waiting()
    else if (kept) say(kept)
  })
  window.addEventListener(WORKSPACE_CHOSEN, (event) => {
    if (shown?.held || event.detail?.key !== 'main') shown?.toast.close()
  })
}
