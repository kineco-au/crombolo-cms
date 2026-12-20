/**
 * "Undo change" on an item the workspace changed (story 677), in its tree menu and its own
 * Actions: asked first, then put back as Main has it. Its own screen opens again as Main has
 * it, or closes where the item was made in the workspace and has gone.
 */
import { UMB_ACTION_EVENT_CONTEXT } from '@umbraco-cms/backoffice/action'
import {
  UmbEntityActionBase,
  UmbRequestReloadStructureForEntityEvent,
} from '@umbraco-cms/backoffice/entity-action'
import { markOf } from './workspace-client.js'
import { marksNow } from './workspace-marks.js'
import { undoChange, undoTarget } from './workspace-undo.js'

export class CromboloUndoChangeAction extends UmbEntityActionBase {
  async execute() {
    const { unique, entityType } = this.args
    const found = undoTarget(unique)
    if (!found) return
    const made = markOf(marksNow().marks, unique) === 'new'
    const { target, workspace } = found
    const item = 'page' in target ? { page: target.page } : { path: target.path }
    if (!(await undoChange(this, workspace.key, { name: target.name, item }))) return
    const events = await this.getContext(UMB_ACTION_EVENT_CONTEXT).catch(() => undefined)
    events?.dispatchEvent(new UmbRequestReloadStructureForEntityEvent({ unique, entityType }))
    const here = decodeURIComponent(location.pathname)
    if (!here.includes(String(unique))) return
    if (made) history.pushState({}, '', here.slice(0, here.indexOf('/workspace/')) || '/')
    else location.reload()
  }
}

export { CromboloUndoChangeAction as api }
