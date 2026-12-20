/**
 * "Copy to workspace…" on an item the workspace changed (story 678), in its tree menu and its
 * own Actions, beside "Undo change": the dialog to copy or move it into another workspace.
 * A move reloads the item's own screen, which now shows it as Main has it.
 */
import { UMB_ACTION_EVENT_CONTEXT } from '@umbraco-cms/backoffice/action'
import {
  UmbEntityActionBase,
  UmbRequestReloadStructureForEntityEvent,
} from '@umbraco-cms/backoffice/entity-action'
import { copyChange } from './workspace-copy.js'
import { undoTarget } from './workspace-undo.js'

export class CromboloCopyChangeAction extends UmbEntityActionBase {
  async execute() {
    const { unique, entityType } = this.args
    const found = undoTarget(unique)
    if (!found) return
    const { target, workspace } = found
    const item = 'page' in target ? { page: target.page } : { path: target.path }
    if (!(await copyChange(this, workspace, { name: target.name, item }))) return
    const events = await this.getContext(UMB_ACTION_EVENT_CONTEXT).catch(() => undefined)
    events?.dispatchEvent(new UmbRequestReloadStructureForEntityEvent({ unique, entityType }))
  }
}

export { CromboloCopyChangeAction as api }
