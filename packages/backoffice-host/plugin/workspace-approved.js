/**
 * Story 787: a workspace approved and waiting to be merged, as its screen shows it
 * (`crombolo-approved-workspace`): who approved it and when, who holds it, and what is in the
 * way; with *Publish*, which merges it, and *Change it*, which asks and then opens it again.
 */
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import { ask } from './ask.js'
import { switchWorkspace } from './workspace-choosing.js'
import { heldIn, tabWorkspace, workspacesApi } from './workspace-client.js'
import { readMarks } from './workspace-marks.js'
import { approvedModel, CHANGE_LABEL, refusalOf } from './workspace-request-model.js'
import { workspacesChanged } from './workspaces-state.js'

const changed = () => {
  workspacesChanged()
  readMarks()
}

/** Merges it; refused, throws what is in the way, in words. */
export async function publishApproved(workspace) {
  try {
    await workspacesApi.merge(workspace.key, [])
  } catch (error) {
    const refusal = refusalOf(error)
    throw new Error([refusal.says, ...refusal.items].join(' '))
  }
  if (tabWorkspace()?.key === workspace.key)
    await switchWorkspace(null, { force: true, reopen: false }).catch(() => {})
  changed()
}

/** Opens it to change once the person says so; answers whether it was. */
export async function changeApproved(host, workspace) {
  const yes = await ask(host, {
    headline: `Change ${workspace.name}?`,
    content: 'It will need approval again.',
    confirmLabel: CHANGE_LABEL,
    color: 'positive',
  })
  if (!yes) return false
  await workspacesApi.reopen(workspace.key)
  changed()
  return true
}

export class CromboloApprovedWorkspace extends LitElement {
  static properties = {
    workspace: { attribute: false },
    _request: { state: true },
    _changes: { state: true },
  }

  willUpdate(changedNow) {
    if (changedNow.has('workspace')) this.#load()
  }

  async #load() {
    const { key } = this.workspace
    const [answer, changes] = await Promise.all([
      workspacesApi.request(key).catch(() => undefined),
      heldIn(key),
    ])
    if (this.workspace.key !== key) return
    this._request = answer?.request?.state === 'approved' ? answer.request : undefined
    this._changes = changes
  }

  render() {
    if (!this._request) return nothing
    const shown = approvedModel(this._request, this._changes)
    return html`<div>${shown.approved}</div>
      ${shown.held ? html`<div class="held">${shown.held}</div>` : nothing}
      ${shown.warnings.map((line) => html`<div class="warning" role="status">${line}</div>`)}`
  }

  static styles = css`
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-3);
    }
    .held {
      color: var(--uui-color-text-alt);
    }
    .warning {
      padding: var(--uui-size-space-3) var(--uui-size-space-4);
      border-radius: var(--uui-border-radius);
      background: var(--uui-color-warning, #fbe7b8);
      color: var(--uui-color-warning-contrast, #3d2c00);
    }
  `
}

if (!customElements.get('crombolo-approved-workspace'))
  customElements.define('crombolo-approved-workspace', CromboloApprovedWorkspace)
