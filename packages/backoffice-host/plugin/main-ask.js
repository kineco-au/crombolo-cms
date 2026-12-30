/**
 * Story 1114: *Edit in workspace* asked before a change made from Main's trees and lists, and
 * before the screen of a new item opens (`main-ask-model.js`). Installed by `workspaces.js`.
 */
import { UmbContextConsumerController } from '@umbraco-cms/backoffice/context-api'
import { html, nothing, render } from '@umbraco-cms/backoffice/external/lit'
import { UMB_NOTIFICATION_CONTEXT } from '@umbraco-cms/backoffice/notification'
import { callerAt, managementUrl } from './api.js'
import { pageDialog } from './dialog-styles.js'
import { asksBeforeNew, fileNamed, mainAsk } from './main-ask-model.js'
import { howMainStands, mainIsLocked } from './main-read-only.js'
import { askedFor, EDIT_WORDS as W } from './main-read-only-model.js'
import { moveToSaved, quietly } from './saved-in.js'
import { switchWorkspace } from './workspace-choosing.js'
import { inAWorkspace, workspacesApi } from './workspace-client.js'

export const MAIN_ASK_WORDS = {
  cancel: 'Cancel',
  notYours: 'Main is changed through workspaces, which you can’t work in.',
}

/** The dialog: the workspaces offered for the item, then *New workspace*. */
function askWhere({ kind, item }) {
  return new Promise((resolve) => {
    let picked
    const content = document.createElement('div')
    const pick = (answer) => {
      picked = answer
      box.close()
    }
    const draw = (workspaces) =>
      render(
        workspaces
          ? html`<uui-menu aria-label=${W.edit}>
              ${workspaces.map(
                ({ key, name }) => html`<uui-menu-item
                  label=${name}
                  @click-label=${() => pick({ key, name })}
                ></uui-menu-item>`,
              )}
              ${workspaces.length > 0 ? html`<hr />` : nothing}
              <uui-menu-item
                label=${W.create}
                @click-label=${() => pick({ create: true })}
              ></uui-menu-item>
            </uui-menu>`
          : html`<uui-loader-bar></uui-loader-bar>`,
        content,
      )
    draw(undefined)
    const box = pageDialog(W.edit, [content], 'crombolo-main-ask-dialog', MAIN_ASK_WORDS.cancel)
    box.addEventListener('close', () => resolve(picked))
    workspacesApi
      .saveInto(askedFor({ kind, unique: item }))
      .then(
        (answer) => answer.workspaces ?? [],
        () => [],
      )
      .then(draw)
  })
}

const read = callerAt(managementUrl)

const firstName = (item) => item?.variants?.find((v) => v?.name)?.name ?? item?.name

/** An item's name in Main, for the workspace made for it. */
async function nameOf({ type, item, named }) {
  if (named) return named
  if (!item || !type) return undefined
  if (item.includes('/')) return fileNamed(item)
  return firstName((await read(`/item/${type}?${new URLSearchParams({ id: item })}`))[0])
}

/** A version put back, with the page or item it is of: the one open, or as the server says. */
async function known(write) {
  if (!write.version) return write
  if (!write.type) {
    const open = /\/edit\/([0-9a-f-]{36})/i.exec(location.pathname)?.[1] ?? ''
    return { ...write, type: 'document', item: open }
  }
  const version = await read(`/${write.type}/${write.version}`)
  const of = version.document ?? version.element
  return { ...write, item: of?.id ?? '', named: firstName(version) }
}

let notifications
let shared

const theAsk = () => {
  shared ??= mainAsk({
    inWorkspace: inAWorkspace,
    stands: async () => ({ locked: await mainIsLocked(), offered: (await howMainStands()).edit }),
    known,
    ask: askWhere,
    nameOf,
    open: workspacesApi.open,
    discard: workspacesApi.discard,
    switchTo: moveToSaved,
    stopped: () => notifications?.peek('warning', { data: { message: MAIN_ASK_WORDS.notYours } }),
    settle: () => new Promise((resolve) => setTimeout(resolve, 800)),
    quietly,
  })
  return shared
}

/** The one asking, for the Management API's client and the back office's own routes alike. */
export const sharedMainAsk = theAsk

export function installMainAsk(host, client) {
  new UmbContextConsumerController(host, UMB_NOTIFICATION_CONTEXT, (context) => {
    notifications = context
  })
  const asking = theAsk()
  client.interceptors.request.use(asking.onRequest)
  client.interceptors.response.use(asking.onResponse)
  client.interceptors.error?.use(asking.onError)
  asksBeforeNew({
    target: window,
    here: () => location.href,
    inWorkspace: inAWorkspace,
    choose: asking.choose,
    switchTo: switchWorkspace,
    discard: workspacesApi.discard,
    go: (url) => history.pushState(null, '', url),
  })
}
