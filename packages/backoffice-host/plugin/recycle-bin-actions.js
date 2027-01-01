/** Story 1154: restoring, deleting and emptying: what each asks, and what follows it. */
import { UMB_ACTION_EVENT_CONTEXT } from '@umbraco-cms/backoffice/action'
import { UmbRequestReloadChildrenOfEntityEvent } from '@umbraco-cms/backoffice/entity-action'
import { html } from '@umbraco-cms/backoffice/external/lit'
import { UmbModalToken, umbOpenModal } from '@umbraco-cms/backoffice/modal'
import { UMB_NOTIFICATION_CONTEXT } from '@umbraco-cms/backoffice/notification'
import { UmbEntityRestoredFromRecycleBinEvent } from '@umbraco-cms/backoffice/recycle-bin'
import { base } from './api.js'
import { ask } from './ask.js'
import { binApi, leftBin } from './recycle-bin-client.js'
import {
  binOf,
  binPath,
  deleteAsk,
  emptyAsk,
  restoredSays,
  typeOf,
  BIN_WORDS as WORDS,
} from './recycle-bin-list-model.js'
import './recycle-bin-parts.js'
import { tellWorkspacesChanged } from './workspace-client.js'
import { changeAddress } from './workspaces-state.js'

export const RESTORE_MODAL = 'Crombolo.Modal.RestoreFromBin'

const RESTORE = new UmbModalToken(RESTORE_MODAL, { modal: { type: 'dialog' } })

const peek = (notifications, color, data) =>
  notifications?.peek(color, { elementName: 'crombolo-bin-toast', data })

const say = async (host, color, data) =>
  peek(await host.getContext(UMB_NOTIFICATION_CONTEXT), color, data)

/** Why something wasn't done; nothing for what the person stopped. */
const sayWhy = (host, error) =>
  error.message ? say(host, 'danger', { message: error.message }) : undefined

/** Restores an item where the person says: `restore-from-bin-modal.js` asks and does it. */
export async function restoreItem(host, item) {
  // Asked for first: the button is gone from the screen once the item is restored.
  const [notifications, events] = await Promise.all([
    host.getContext(UMB_NOTIFICATION_CONTEXT),
    host.getContext(UMB_ACTION_EVENT_CONTEXT),
  ])
  const restored = await umbOpenModal(host, RESTORE, { data: { item } }).catch(() => undefined)
  if (!restored) return
  const { to, names, change } = restored
  const { entityType } = binOf(item.kind)
  const within = to
    ? item.kind === 'library'
      ? 'element-folder'
      : entityType
    : `${entityType}-root`
  for (const event of [
    new UmbEntityRestoredFromRecycleBinEvent({ entityType: typeOf(item), unique: item.key }),
    new UmbRequestReloadChildrenOfEntityEvent({ entityType: within, unique: to }),
  ])
    events?.dispatchEvent(event)
  leftBin(item.key)
  tellWorkspacesChanged()
  peek(notifications, 'positive', {
    message: restoredSays(names),
    ...(change ? { href: changeAddress(change), label: WORDS.change } : {}),
  })
}

const contentOf = ({ note, rows, more }) =>
  html`${note ? html`<p>${note}</p>` : ''}${
    rows.length > 0 || more
      ? html`<crombolo-bin-rows
        .title=${WORDS.with}
        .rows=${rows.map(({ name, noun }) => ({ label: name, says: noun }))}
        .more=${more}
      ></crombolo-bin-rows>`
      : ''
  }`

export async function deleteItem(host, item) {
  const asks = deleteAsk(item)
  if (
    !(await ask(host, {
      headline: asks.title,
      content: contentOf(asks),
      confirmLabel: WORDS.delete,
    }))
  )
    return
  try {
    await binApi.delete(item)
  } catch (error) {
    return sayWhy(host, error)
  }
  history.pushState(null, '', `${base()}/${binPath(item.kind)}`)
  leftBin(item.key)
  tellWorkspacesChanged()
}

export async function emptyBin(host, kind, list) {
  const { title, rows } = emptyAsk(kind, list)
  const content = html`<crombolo-bin-rows .rows=${rows}></crombolo-bin-rows>`
  if (!(await ask(host, { headline: title, content, confirmLabel: WORDS.empty }))) return
  try {
    await binApi.empty(kind)
  } catch (error) {
    await sayWhy(host, error)
  }
  tellWorkspacesChanged()
}
