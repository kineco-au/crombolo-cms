/**
 * Deleting a language in Main (story 839): an administrator is told what goes with it, or which
 * workspaces keep it, first. One nothing uses, and one in a workspace, is Umbraco's own delete.
 */
import { UMB_ACTION_EVENT_CONTEXT } from '@umbraco-cms/backoffice/action'
import {
  UmbDeleteEntityAction,
  UmbEntityDeletedEvent,
  UmbRequestReloadStructureForEntityEvent,
} from '@umbraco-cms/backoffice/entity-action'
import { umbExtensionsRegistry } from '@umbraco-cms/backoffice/extension-registry'
import { UmbLocalizationController } from '@umbraco-cms/backoffice/localization-api'
import { UMB_NOTIFICATION_CONTEXT } from '@umbraco-cms/backoffice/notification'
import { callerOf } from './api.js'
import { actionElement } from './dialog-actions.js'
import { pageDialog } from './dialog-styles.js'
import { languageDeletion } from './language-delete-model.js'
import { rereadLanguages } from './languages.js'
import { inAWorkspace } from './workspace-rollback-condition.js'
import { workspaceAddress } from './workspaces-state.js'

const languages = callerOf('languages')

const textIn = (tag, text, className = '') => {
  const made = document.createElement(tag)
  made.textContent = text
  if (className) made.className = className
  return made
}

function rowOf(row, strong) {
  const item = document.createElement('li')
  const name = textIn(row.workspace ? 'a' : 'span', row.name)
  if (row.workspace) name.href = workspaceAddress(row.workspace)
  item.append(name)
  if (row.tag) item.append(textIn('span', row.tag, `tag ${row.state}`))
  else if (row.says) item.append(textIn(strong ? 'strong' : 'span', row.says))
  return item
}

/** A heading over its rows, the first few of a long list until the rest are asked for. */
function sectionOf({ label, rows, strong, first = rows.length, more }) {
  const list = document.createElement('ul')
  list.className = 'rows'
  list.append(...rows.slice(0, first).map((row) => rowOf(row, strong)))
  if (more) {
    const item = document.createElement('li')
    const rest = textIn('button', `${more} more`, 'more')
    rest.type = 'button'
    rest.addEventListener('click', () => {
      const shown = rows.slice(first).map((row) => rowOf(row, strong))
      shown[0].tabIndex = -1
      item.replaceWith(...shown)
      shown[0].focus()
    })
    item.append(rest)
    list.append(item)
  }
  return [textIn('h4', label), list]
}

/** Asks with what is in it, and deletes it; asked again where that has changed. */
function askAndDelete(unique, deletion, said = '') {
  const model = languageDeletion(deletion)
  return new Promise((resolve) => {
    let next = () => resolve(false)
    const problem = textIn('p', said)
    problem.setAttribute('role', 'alert')
    problem.hidden = said === ''
    const button =
      model.action &&
      actionElement({
        kind: 'danger',
        label: model.action,
        onClick: async () => {
          button.setAttribute('disabled', '')
          problem.hidden = true
          try {
            await languages(`/${encodeURIComponent(unique)}?seen=${deletion.seen}`, {
              method: 'DELETE',
            })
            next = () => resolve(true)
            box.close()
          } catch (error) {
            const now =
              error.body?.deletion ??
              (error.body?.heldBy && { ...deletion, heldBy: error.body.heldBy })
            if (now) {
              const asked = error.body.deletion ? error.message : ''
              next = () => resolve(askAndDelete(unique, now, asked))
              box.close()
              return
            }
            problem.textContent = error.message
            problem.hidden = false
            button.removeAttribute('disabled')
          }
        },
      })
    button?.setAttribute('look', 'primary')
    const box = pageDialog(
      model.title,
      [...model.sections.flatMap(sectionOf), problem, ...(button ? [button] : [])],
      'crombolo-language-dialog',
      model.close,
    )
    for (const link of box.querySelectorAll('a')) link.addEventListener('click', () => box.close())
    box.addEventListener('close', () => next())
  })
}

export class CromboloDeleteLanguageAction extends UmbDeleteEntityAction {
  async execute() {
    const { unique } = this.args
    const deletion = inAWorkspace()
      ? undefined
      : await languages(`/${encodeURIComponent(unique)}/deletion`).catch(() => undefined)
    // Refused to anyone but an administrator, whose delete says what is in the way itself.
    if (!deletion || !languageDeletion(deletion)) return super.execute()
    if (await askAndDelete(unique, deletion)) await this.#deleted()
  }

  async #deleted() {
    rereadLanguages(umbExtensionsRegistry)
    const about = { unique: this.args.unique, entityType: this.args.entityType }
    const events = await this.getContext(UMB_ACTION_EVENT_CONTEXT)
    events?.dispatchEvent(new UmbEntityDeletedEvent(about))
    events?.dispatchEvent(new UmbRequestReloadStructureForEntityEvent(about))
    const told = await this.getContext(UMB_NOTIFICATION_CONTEXT)
    told?.peek('positive', {
      data: { message: new UmbLocalizationController(this).term('general_deleted') },
    })
  }
}

export { CromboloDeleteLanguageAction as api }
