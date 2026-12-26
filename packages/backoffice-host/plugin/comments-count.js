/**
 * Story 849: how many comments an item of a workspace has, which opens the Comments panel at its
 * thread; *Comment*, for one rejected with none; and a published workspace's count.
 */
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import { commentCount, itemTalk, listed, sameItem } from './comments-model.js'
import { commentsState } from './comments-state.js'

/** Reads a workspace's comments while its host is shown, and draws the host again as they change. */
export class TalkController {
  #host
  #keyOf
  #key
  #stop
  #changed = () => this.#host.requestUpdate()

  constructor(host, keyOf) {
    this.#host = host
    this.#keyOf = keyOf
    host.addController(this)
  }

  hostConnected() {
    commentsState.addEventListener('change', this.#changed)
    this.#follow()
  }

  hostUpdated() {
    this.#follow()
  }

  hostDisconnected() {
    commentsState.removeEventListener('change', this.#changed)
    this.#stop?.()
    this.#stop = undefined
    this.#key = undefined
  }

  #follow() {
    const key = this.#host.isConnected ? this.#keyOf() : undefined
    if (key === this.#key) return
    this.#key = key
    const before = this.#stop
    this.#stop = key ? commentsState.inWorkspace(key) : undefined
    before?.()
  }
}

/** An item's count, or *Comment*, or nothing; `talkStyles` goes with it. */
export function talkLink(item) {
  const { count, fresh, thread, asks } = itemTalk(commentsState.talk, item)
  if (count > 0) {
    const says = commentCount(count, fresh)
    return html`<button
      type="button"
      class="talk"
      aria-label=${`${says} on ${item.name}`}
      @click=${() => commentsState.show(thread.id)}
    >${says}</button>`
  }
  if (!asks || sameItem(commentsState.draft?.item, item)) return nothing
  return html`<button
    type="button"
    class="talk"
    aria-label=${`Comment on ${item.name}`}
    @click=${() => commentsState.compose({ item, name: item.name })}
  >Comment</button>`
}

/** Whether `talkLink` shows a count, so who marked it is in the thread. */
export const hasTalk = (item) => itemTalk(commentsState.talk, item).count > 0

export const talkStyles = css`
  .talk {
    min-height: 44px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--uui-color-interactive-emphasis);
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
  }
  .talk:focus-visible {
    outline: 2px solid var(--uui-color-focus);
    outline-offset: 2px;
  }
`

/** A published workspace's comments, counted, opening the panel at the newest. */
class CromboloWorkspaceTalkElement extends LitElement {
  static properties = { workspaceKey: { attribute: false } }

  constructor() {
    super()
    new TalkController(this, () => this.workspaceKey)
  }

  render() {
    if (commentsState.workspace?.key !== this.workspaceKey) return nothing
    const threads = commentsState.talk?.threads ?? []
    if (threads.length === 0) return nothing
    const newest = listed(threads, true)[0] ?? listed(threads, false)[0]
    return html`<button type="button" class="talk" @click=${() => commentsState.show(newest.id)}>
      ${commentCount(threads.reduce((n, t) => n + t.comments.length, 0))}
    </button>`
  }

  static styles = [
    talkStyles,
    css`
      :host {
        display: inline-flex;
        align-items: center;
      }
    `,
  ]
}

if (!customElements.get('crombolo-workspace-talk'))
  customElements.define('crombolo-workspace-talk', CromboloWorkspaceTalkElement)
