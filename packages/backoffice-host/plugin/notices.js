/**
 * Notices a host left for the person signed in (story 395), such as whether what they
 * published went live: each shown once, when the back office opens and while it stays open.
 * One with a link has a button that follows it, and stays until it is closed (story 858).
 */
import { UmbContextConsumerController } from '@umbraco-cms/backoffice/context-api'
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UMB_NOTIFICATION_CONTEXT } from '@umbraco-cms/backoffice/notification'
import { callerOf } from './api.js'
import { shownAs } from './notices-model.js'
import { savesDone } from './saved-in.js'
import { backOfficeBase } from './sides.js'

const EVERY_MS = 15_000

/** Follows a link: a back office path as a click on one does, an address in a new tab. */
const follow = ({ path, away }) => {
  if (path) history.pushState(null, '', path)
  else window.open(away, '_blank', 'noopener,noreferrer')
}

export class CromboloNoticeElement extends LitElement {
  static properties = { data: { attribute: false } }

  render() {
    if (!this.data) return nothing
    const { color, headline, message, goes, linkLabel } = this.data
    return html`<uui-toast-notification-layout>
      ${headline ? html`<strong>${headline}</strong>` : nothing}
      <div id="message">${message}</div>
      ${
        goes
          ? html`<uui-button
              class=${color || 'info'}
              label=${linkLabel}
              @click=${() => follow(goes)}
            ></uui-button>`
          : nothing
      }
      ${color ? nothing : html`<div id="edge"></div>`}
    </uui-toast-notification-layout>`
  }

  static styles = css`
    strong {
      display: block;
      font-size: var(--uui-type-default-size, 16px);
      overflow-wrap: anywhere;
    }
    #message {
      overflow-wrap: anywhere;
      white-space: pre-line;
    }
    #edge {
      position: absolute;
      inset: 0;
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius-3);
      pointer-events: none;
    }
    uui-button {
      margin-top: var(--uui-size-space-4, 12px);
      font-weight: 700;
      --uui-button-border-radius: 50px;
      --uui-button-background-color: var(--on);
      --uui-button-background-color-hover: var(--on);
      --uui-button-contrast: var(--of);
      --uui-button-contrast-hover: var(--of);
    }
    uui-button:focus-within {
      outline: 2px solid var(--on);
      outline-offset: 2px;
      border-radius: 50px;
    }
    .positive {
      --of: var(--uui-color-positive);
      --on: var(--uui-color-positive-contrast);
    }
    .danger {
      --of: var(--uui-color-danger);
      --on: var(--uui-color-danger-contrast);
    }
    .info {
      --of: var(--uui-color-surface);
      --on: var(--uui-color-text);
    }
  `
}

if (!customElements.get('crombolo-notice'))
  customElements.define('crombolo-notice', CromboloNoticeElement)

/** The person's notices not yet seen; none when the site cannot say. */
export const takeNotices = async (send) => {
  const ask = callerOf('notices', { send, headers: { accept: undefined } })
  const body = await ask('/mine').catch(() => undefined)
  return Array.isArray(body?.items) ? body.items : []
}

export const onInit = (host) => {
  new UmbContextConsumerController(host, UMB_NOTIFICATION_CONTEXT, (notifications) => {
    if (!notifications) return
    const show = async () => {
      for (const notice of await takeNotices()) {
        const { color, stays, own, data } = shownAs(notice, {
          origin: location.origin,
          base: backOfficeBase(),
        })
        await savesDone()
        const toast = notifications[stays ? 'stay' : 'peek'](
          color,
          own ? { elementName: 'crombolo-notice', data: { ...data, color } } : { data },
        )
        // No colour of its own is the surface's, which the back office cannot be asked for.
        if (!color) toast.element.color = ''
      }
    }
    void show()
    setInterval(() => void show(), EVERY_MS)
  })
}
