/**
 * Story 785: publishing as back-office code sees it, `@crombolo/crombolo/publishing`: the six
 * calls, each one request to `<plugin>/api/publishing/{action}`, and the two events the back
 * office answers them with. A site's code bundles this as a copy, so what is sent and said here
 * is a contract between releases (docs/backoffice-hosting.md, "Publishing"). It imports nothing
 * but `workspace-contract.js` and `screen-words.js`.
 */
import { forScreen, publishingForScreen } from './screen-words.js'
import { currentWorkspace } from './workspace-contract.js'

/**
 * On `window`, cancelable, with `{ page, resolve }`: asks the back office for what is typed in a
 * page open in this tab's editor. It cancels it to take it on, and resolves with
 * `{ page, values }`, `values` as the Management API takes a page, or with nothing where the
 * editor holds nothing unsaved.
 */
export const EDITOR_VALUES = 'crombolo:editor-values'

/** On `window`, with `{ action, page, answer }`, after each call that left something done or kept. */
export const PUBLISHED = 'crombolo:published'

/** Why a call throws: it could not ask. */
export const PUBLISHING_WORDS = {
  signedOut: 'You are signed out.',
  noAnswer: 'The server did not answer.',
}

const base = () =>
  (globalThis.document?.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(
    /\/$/,
    '',
  )

const iso = (at) => (at instanceof Date ? at.toISOString() : at ? String(at) : undefined)

const common = (options) => ({
  ...(options.send === false ? { send: false } : {}),
  ...(options.note ? { note: String(options.note) } : {}),
  ...(options.withoutApproval !== undefined
    ? { withoutApproval: String(options.withoutApproval) }
    : {}),
  ...(options.dryRun ? { dryRun: true } : {}),
})

/** What is typed in `page` in this tab's editor, or undefined: asked of the back office. */
const typed = (page, target = globalThis.window) =>
  new Promise((resolve) => {
    if (!target || !page) return resolve(undefined)
    const asked = new CustomEvent(EDITOR_VALUES, {
      cancelable: true,
      detail: { page: String(page), resolve },
    })
    if (target.dispatchEvent(asked)) resolve(undefined)
  })

/**
 * Sends one action. Throws only where it could not ask; every answer the server gives is
 * returned, a refusal among them.
 */
async function ask(action, page, body) {
  const workspace = currentWorkspace()
  let response
  try {
    response = await fetch(`${base()}/crombolo/api/publishing/${action}`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        ...(workspace && workspace.key !== 'main' ? { 'crombolo-workspace': workspace.key } : {}),
      },
      body: JSON.stringify(body),
    })
  } catch {
    throw new Error(PUBLISHING_WORDS.noAnswer)
  }
  if (response.status === 401) throw new Error(PUBLISHING_WORDS.signedOut)
  const said = await response.json().catch(() => undefined)
  if (!said) throw new Error(PUBLISHING_WORDS.noAnswer)
  const answer = response.ok
    ? publishingForScreen(said)
    : {
        outcome: 'refused',
        reasons: [forScreen(String(said.message ?? said.detail ?? said.title ?? ''))].filter(
          Boolean,
        ),
        keptIn: null,
      }
  if ((answer.outcome !== 'refused' || answer.keptIn) && !answer.dryRun)
    globalThis.window?.dispatchEvent(
      new CustomEvent(PUBLISHED, { detail: { action, page, answer } }),
    )
  return answer
}

/** A page's action, with what is typed in it in this tab's editor saved first. */
async function onPage(action, page, body, values) {
  const open = values ? undefined : await typed(page)
  const given = values ?? open?.values
  const made = open?.made === true
  return ask(action, page, {
    ...body,
    ...(made ? {} : { page: String(page) }),
    ...(given ? { values: given } : {}),
  })
}

/**
 * Saves the page as a draft, in Main, by a merge, or in the tab's workspace; `into` a workspace
 * by `{ key }`, or a new one by `{ name }`.
 */
export const saveDraft = (page, options = {}) =>
  onPage(
    'save-draft',
    page,
    { ...(options.into ? { into: options.into } : {}), ...common(options) },
    options.values,
  )

/**
 * Publishes the page in Main, `below` with the pages below it, in `cultures` or all of them.
 * Refused in a workspace, whose pages go live with it.
 */
export const publish = (page, options = {}) =>
  onPage('publish', page, {
    ...(options.cultures ? { cultures: options.cultures } : {}),
    ...(options.below ? { below: true } : {}),
    ...common(options),
  })

/** Refused since 0.118.0: a page has no time of its own. A workspace is what is scheduled. */
export const schedule = (page, options = {}) =>
  onPage('schedule', page, {
    ...(options.cultures ? { cultures: options.cultures } : {}),
    ...(options.publishAt ? { publishAt: iso(options.publishAt) } : {}),
    ...(options.unpublishAt ? { unpublishAt: iso(options.unpublishAt) } : {}),
    ...common(options),
  })

/** Takes the page down, in `cultures` or all of them, as last saved: nothing typed is saved. */
export const unpublish = (page, options = {}) =>
  ask('unpublish', String(page), {
    page: String(page),
    ...(options.cultures ? { cultures: options.cultures } : {}),
    ...common(options),
  })

/** Brings a page taken down back, in `cultures` or all of them: it goes live with the tab's workspace. */
export const bringBack = (page, options = {}) =>
  ask('bring-back', String(page), {
    page: String(page),
    ...(options.cultures ? { cultures: options.cultures } : {}),
    ...(options.dryRun ? { dryRun: true } : {}),
  })

/**
 * Publishes a workspace by its key, now or whole at `at`. A site on an earlier release refuses
 * one with a time.
 */
export const publishWorkspace = (workspace, options = {}) =>
  ask('workspace', undefined, {
    workspace: String(workspace),
    ...(options.at ? { publishAt: iso(options.at) } : {}),
    ...common(options),
  })
