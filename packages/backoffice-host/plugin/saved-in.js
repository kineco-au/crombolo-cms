/**
 * Story 792: the back office's own toast, "Saved to <workspace>", in place of "Document saved"
 * and its like. *Publish…*, *Request to publish…* (story 1211) or *Send for approval* leads to the
 * workspace's *Scheduling* (story 1115); where the change was made in Main and this tab stays
 * there, *Open* opens the item in the workspace, in a tab of its own (`saved-in-model.js`).
 * Installed by `workspaces.js`.
 */
import { UmbContextConsumerController } from '@umbraco-cms/backoffice/context-api'
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UMB_NOTIFICATION_CONTEXT } from '@umbraco-cms/backoffice/notification'
import {
  moveAndSay,
  SAVED_IN_WORDS,
  savedInPublish,
  savedToasts,
  savesSaid,
  sayKept,
} from './saved-in-model.js'
import { currentSide } from './sides.js'
import { switchWorkspace } from './workspace-choosing.js'
import { currentWorkspace, readAlone, tabWorkspace } from './workspace-client.js'
import { showWorkspace } from './workspaces-state.js'

export class CromboloSavedInElement extends LitElement {
  static properties = { data: { attribute: false }, _publish: { state: true } }

  willUpdate(changed) {
    if (changed.has('data') && this.data?.key && !this.data.href) void this.#read(this.data.key)
  }

  /** The button waits for the workspace read alone, which says whether it may only be asked for. */
  async #read(key) {
    const view = await readAlone({ key })
    if (this.data?.key === key) this._publish = savedInPublish(view)
  }

  render() {
    if (!this.data) return nothing
    return html`<uui-toast-notification-layout>
      <span>${this.data.message}</span>
      ${
        this.data.href
          ? html`<a href=${this.data.href} target="_blank" rel="noopener">${SAVED_IN_WORDS.open}</a>`
          : this._publish
            ? html`<uui-button
                label=${this._publish.label}
                @click=${() => showWorkspace(this.data.key, this._publish.view)}
              ></uui-button>`
            : nothing
      }
    </uui-toast-notification-layout>`
  }

  static styles = css`
    a {
      margin-left: var(--uui-size-space-3, 9px);
      color: inherit;
    }
    uui-button {
      margin-left: var(--uui-size-space-3, 9px);
      font-weight: 700;
      --uui-button-border-radius: 50px;
      --uui-button-border-width: 1px;
      --uui-button-border-color: currentColor;
      --uui-button-background-color: transparent;
      --uui-button-background-color-hover: transparent;
      --uui-button-contrast: currentColor;
      --uui-button-contrast-hover: currentColor;
    }
    uui-button:focus-within {
      outline: 2px solid currentColor;
      outline-offset: 2px;
      border-radius: 50px;
    }
  `
}

if (!customElements.get('crombolo-saved-in'))
  customElements.define('crombolo-saved-in', CromboloSavedInElement)

const toasts = savedToasts()
let notifications

/** Runs a save made from Main into a workspace, whose own success toasts are not shown. */
export const quietly = toasts.quietly

/** Resolves once no change is being saved in a workspace. */
export const savesDone = toasts.free

/** Says where a change was saved; with `href`, offers *Open*, else *Publish…*. */
export const saySavedIn = (workspace, href) =>
  toasts.say(() =>
    // The back office reads `message` out.
    notifications?.peek('positive', {
      elementName: 'crombolo-saved-in',
      data: { message: SAVED_IN_WORDS.savedTo(workspace.name), href, key: workspace.key },
    }),
  )

/** What says where a save made in this tab's workspace went: the clients' requests go through it. */
export const saves = savesSaid({
  current: () => (currentSide() === 'live' ? undefined : tabWorkspace()),
  quietly,
  say: (workspace) => saySavedIn(workspace),
  settle: () => new Promise((resolve) => setTimeout(resolve, 300)),
})

/** The tab moved to the workspace `{ key, name }` its change was saved in, and told so. */
export const moveToSaved = ({ key, name }) =>
  moveAndSay(
    { key, name },
    {
      switchTo: (to) => switchWorkspace(to, { force: true }),
      say: saySavedIn,
      address: location.href,
      storage: globalThis.sessionStorage,
    },
  )

export function installSavedIn(host, client) {
  client.interceptors.request.use(saves.onRequest)
  client.interceptors.response.use(saves.onResponse)
  client.interceptors.error?.use(saves.onError)
  new UmbContextConsumerController(host, UMB_NOTIFICATION_CONTEXT, (context) => {
    if (!context || notifications) return
    notifications = context
    context.notifications.subscribe(toasts.watch)
    sayKept({
      storage: globalThis.sessionStorage,
      current: currentWorkspace(),
      say: saySavedIn,
    })
  })
}
