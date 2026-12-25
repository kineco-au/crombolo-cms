/**
 * Comments in the page editor (story 583): the mark beside each field, which says how many
 * open comments it has and starts one, and the links in e-mails (`?comments=<thread>`).
 */
import { UMB_DOCUMENT_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/document'
import { UmbElementMixin } from '@umbraco-cms/backoffice/element-api'
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import { markLabel, openOn } from './comments-model.js'
import { commentsHere, commentsState } from './comments-state.js'
import { inPageTools } from './page-editor.js'

class CromboloCommentMarkElement extends UmbElementMixin(LitElement) {
  static properties = {
    field: { attribute: false },
    _page: { state: true },
  }

  #changed = () => this.requestUpdate()

  constructor() {
    super()
    this.consumeContext(UMB_DOCUMENT_WORKSPACE_CONTEXT, (workspace) => {
      if (workspace)
        this.observe(workspace.unique, (unique) => {
          this._page = unique
        })
    })
  }

  connectedCallback() {
    super.connectedCallback()
    commentsState.addEventListener('change', this.#changed)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    commentsState.removeEventListener('change', this.#changed)
  }

  #open() {
    const { alias, name, culture } = this.field
    const thread = commentsState.threads.find((t) => !t.resolved && openOn([t], alias, culture) > 0)
    if (thread) commentsState.show(thread.id)
    else commentsState.compose({ property: alias, name, culture })
  }

  render() {
    if (!this.field || !this._page || commentsState.page?.key !== this._page) return nothing
    const { alias, name, culture } = this.field
    const count = openOn(commentsState.threads, alias, culture)
    this.toggleAttribute('open', count > 0)
    const label = markLabel(name, count)
    return html`<uui-button compact label=${label} title=${label} @click=${this.#open}>
      <uui-icon name="icon-chat"></uui-icon>${count > 0 ? html`<span>${count}</span>` : nothing}
    </uui-button>`
  }

  static styles = css`
    :host { display: inline-block; }
    uui-button { font-size: var(--uui-type-small-size); }
    span { margin-left: var(--uui-size-space-1); font-weight: 700; }
    :host([open]) uui-button { color: var(--uui-color-interactive); }
  `
}

customElements.define('crombolo-comment-mark', CromboloCommentMarkElement)

/** The thread an e-mail's link names, taken from the address. */
function threadAsked() {
  const url = new URL(location.href)
  const thread = url.searchParams.get('comments')
  if (!thread) return undefined
  url.searchParams.delete('comments')
  history.replaceState(history.state, '', url)
  return thread
}

export const onInit = async () => {
  // The page's editor in Page tools has no room of its own for them (story 582).
  if (!commentsHere() || inPageTools()) return
  const { umbCromboloHooks } = await import('@umbraco-cms/backoffice/extension-registry')
  umbCromboloHooks.propertyMark = (field) => {
    const mark = document.createElement('crombolo-comment-mark')
    mark.field = field
    return mark
  }
  const thread = threadAsked()
  if (!thread) return
  // The workspace switch is ready a moment after the back office starts.
  for (let tries = 0; tries < 20; tries++) {
    try {
      return await commentsState.openThread(thread)
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
  }
}
