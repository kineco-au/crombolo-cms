/**
 * "Update from Main" in an item's Actions and its tree menu (story 679): on the item's own
 * screen it begins there, the update view taking the screen's place where it must ask;
 * elsewhere the Changes panel opens on the item and begins it.
 */
import { UmbEntityActionBase } from '@umbraco-cms/backoffice/entity-action'
import { changesPanel } from './workspace-changes.js'
import { undoTarget } from './workspace-undo.js'
import { updateOnScreen } from './workspace-update-line.js'

export class CromboloUpdateFromMainAction extends UmbEntityActionBase {
  async execute() {
    const { unique } = this.args
    if (updateOnScreen(unique)) return
    const found = undoTarget(unique)
    if (!found) return
    const { target, workspace } = found
    const item = 'page' in target ? { page: target.page } : { path: target.path }
    changesPanel(workspace, this, { item, update: true })
  }
}

export { CromboloUpdateFromMainAction as api }
