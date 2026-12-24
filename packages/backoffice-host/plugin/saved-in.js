/**
 * Story 792: the back office's own toast, "Saved in <workspace>", in place of "Document saved"
 * and its like where a change made in Main goes into a workspace. *Open* opens the item there,
 * in a tab of its own, where this tab stays in Main (`saved-in-model.js`). Installed by
 * `workspaces.js`.
 */
import { UmbContextConsumerController } from '@umbraco-cms/backoffice/context-api'
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UMB_NOTIFICATION_CONTEXT } from '@umbraco-cms/backoffice/notification'
import { moveAndSay, SAVED_IN_WORDS, savedToasts, sayKept } from './saved-in-model.js'
import { switchWorkspace } from './workspace-choosing.js'
import { currentWorkspace } from './workspace-client.js'

export class CromboloSavedInElement extends LitElement {
  static properties = { data: { attribute: false } }

  render() {
    if (!this.data) return nothing
    return html`<uui-toast-notification-layout>
      <span>${this.data.message}</span>
      ${
        this.data.href
          ? html`<a href=${this.data.href} target="_blank" rel="noopener">${SAVED_IN_WORDS.open}</a>`
          : nothing
      }
    </uui-toast-notification-layout>`
  }

  static styles = css`
    a {
      margin-left: var(--uui-size-space-3, 9px);
      color: inherit;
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

/** Says where a change was saved; with `href`, offers *Open*. */
export const saySavedIn = (workspace, href) =>
  toasts.say(() =>
    // The back office reads `message` out.
    notifications?.peek('positive', {
      elementName: 'crombolo-saved-in',
      data: { message: SAVED_IN_WORDS.savedIn(workspace.name), href },
    }),
  )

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

export function installSavedIn(host) {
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
