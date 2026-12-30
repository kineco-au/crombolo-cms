/**
 * Story 669: a change in Main to a page a workflow covers is made in a workspace. The
 * refusal asks for a new workspace's name, starting as the page's; Create workspace opens
 * it, sends the same request there, so nothing typed is lost, and switches to it. Cancel
 * leaves the refusal as it came. Story 671: *Publish without approval*, for a publisher every
 * covering workflow lets skip it, sends it to Main; story 672: for an administrator where it
 * does not, once a *Reason* is typed. Story 703: titled *New workspace*, with the reason in an
 * info box under the title. Registered by `workspaces.js`.
 */

import {
  coveredPrompt,
  nameGiven,
  PROMPT_WORDS,
  promptModel,
  reasonGiven,
  WITHOUT_APPROVAL,
  withReason,
} from './covered-prompt-model.js'
import './callout.js'
import { CANCELLED_HEADER } from './api.js'
import { actionElement } from './dialog-actions.js'
import { useDialogStyles } from './dialog-styles.js'
import { sharedMainAsk } from './main-ask.js'
import { moveToSaved, quietly, saves } from './saved-in.js'
import { currentWorkspace, workspacesApi } from './workspace-client.js'

/**
 * The prompt, on the page: resolves to the name given, `WITHOUT_APPROVAL` for *Publish
 * without approval* (with the reason, an administrator's), or undefined when cancelled.
 */
export function askForWorkspace(covered, doc = document) {
  const model = promptModel(covered)
  return new Promise((resolve) => {
    useDialogStyles()
    const box = doc.createElement('dialog')
    box.className = 'crombolo-dialog crombolo-workspace-dialog crombolo-covered-dialog'
    box.setAttribute('aria-label', model.title)
    const layout = doc.createElement('uui-dialog-layout')
    layout.headline = model.title
    const form = doc.createElement('form')
    form.id = 'crombolo-covered-form'
    const info = doc.createElement('crombolo-callout')
    info.setAttribute('kind', 'info')
    info.textContent = model.info
    form.append(info)
    const label = doc.createElement('label')
    const span = doc.createElement('span')
    span.textContent = PROMPT_WORDS.name
    const input = doc.createElement('input')
    input.type = 'text'
    input.name = 'workspace'
    input.maxLength = 255
    input.value = model.name
    label.append(span, input)
    if (model.inWorkspace) form.append(label)
    // Story 672: an administrator says why, before Publish without approval is offered.
    const reason = model.needsReason ? doc.createElement('textarea') : undefined
    if (reason) {
      const why = doc.createElement('label')
      const said = doc.createElement('span')
      said.textContent = PROMPT_WORDS.reason
      reason.name = 'reason'
      reason.rows = 2
      why.append(said, reason)
      form.append(why)
    }
    let answered = false
    const done = (name) => {
      if (answered) return
      answered = true
      box.close()
      box.remove()
      resolve(name)
    }
    const create = actionElement({
      kind: 'primary',
      label: PROMPT_WORDS.create,
      disabled: !nameGiven(model.name),
      onClick: () => form.requestSubmit(),
    })
    input.addEventListener('input', () => {
      create.disabled = !nameGiven(input.value)
    })
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      const name = model.inWorkspace && nameGiven(input.value)
      if (name) done(name)
    })
    const cancel = actionElement({
      kind: 'secondary',
      label: PROMPT_WORDS.cancel,
      onClick: () => done(undefined),
    })
    const skip =
      model.maySkip &&
      actionElement({
        kind: 'danger',
        label: PROMPT_WORDS.skip,
        disabled: Boolean(reason),
        onClick: () => {
          if (!reason) return done(WITHOUT_APPROVAL)
          const why = reasonGiven(reason.value)
          if (why) done(withReason(why))
        },
      })
    reason?.addEventListener('input', () => {
      if (skip) skip.disabled = !reasonGiven(reason.value)
    })
    layout.append(form, ...(skip ? [skip] : []), cancel, ...(model.inWorkspace ? [create] : []))
    box.append(layout)
    box.addEventListener('cancel', () => done(undefined))
    doc.body.append(box)
    box.showModal()
    if (!model.inWorkspace) return reason?.focus()
    input.focus()
    input.select()
  })
}

let shared

/** The one prompt, so a switch it begins holds for the Management API and the own routes alike. */
const thePrompt = () => {
  shared ??= coveredPrompt({
    ask: askForWorkspace,
    open: (name) => workspacesApi.open(name),
    send: (request) => fetch(request),
    switchTo: (key, name) => moveToSaved({ key, name }),
    quietly,
    chosen: () => currentWorkspace(),
    settle: () => new Promise((resolve) => setTimeout(resolve, 800)),
  })
  return shared
}

/**
 * `fetch` for the back office's own routes that write what a workspace can hold: asked where
 * before it is sent (story 1114), and, story 684, as the Management API's client is when Main
 * refuses it as covered.
 */
export async function coveredFetch(input, init) {
  const prompt = thePrompt()
  const asking = sharedMainAsk()
  let request
  try {
    request = saves.onRequest(prompt.onRequest(await asking.onRequest(new Request(input, init))))
  } catch (error) {
    if (error?.name !== 'AbortError') throw error
    return new Response(null, { status: 409, headers: { [CANCELLED_HEADER]: 'true' } })
  }
  try {
    const response = await fetch(request)
    asking.onResponse(response, request)
    saves.onResponse(response, request)
    return prompt.onResponse(response, request)
  } catch (error) {
    asking.onError(error, undefined, request)
    saves.onError(error, undefined, request)
    throw error
  }
}

/** Installs the prompt on the Management API's client. */
export function installCoveredPrompt(client) {
  const prompt = thePrompt()
  client.interceptors.request.use(prompt.onRequest)
  client.interceptors.response.use(prompt.onResponse)
  return prompt
}
