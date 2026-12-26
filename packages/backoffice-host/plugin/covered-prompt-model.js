/**
 * Story 669: what the covered prompt decides (`covered-prompt.js`), with nothing of the page
 * itself, so each part is tested on its own. A write to Main the server refuses as covered
 * (`operationStatus: 'Covered'`) asks for a workspace; the same request is sent there. Story
 * 671: where every covering workflow lets whoever asked skip it, *Publish without approval*
 * sends it again to Main, saying so. Story 672: where they may not, an administrator may still,
 * with a *Reason*, which goes with it. Story 684: media, a Library item, a file of *Types and
 * code* or a *Settings* value a workflow's kind covers asks the same, titled by the kind. Where
 * Main takes changes only from a workspace, every write to Main asks it, with no skip. Story 703: it is
 * titled *New workspace*, and an info box under the title gives the reason. Story 906: a member type
 * is in no workspace, so none is offered: an administrator gives a reason, and nobody else is asked.
 */

import { KINDS } from './workflow-covers-model.js'

const KIND_WORDS = Object.fromEntries(KINDS)

export const PROMPT_WORDS = {
  title: 'New workspace',
  covers: (workflow, kind) =>
    KIND_WORDS[kind] ? `${workflow} covers ${KIND_WORDS[kind]}` : `${workflow} covers this page`,
  workspaceOnly: 'Main takes changes only from a workspace',
  needsWorkspace: (why) => `${why}, so this change needs a new workspace.`,
  name: 'Workspace',
  create: 'Create workspace',
  cancel: 'Cancel',
  skip: 'Publish without approval',
  reason: 'Reason',
}

const HEADER = 'Crombolo-Workspace'
/** Story 716: an administrator's plain Save of a covered page, which keeps the draft in Main. */
export const DRAFT_IN_MAIN_HEADER = 'Crombolo-Draft-In-Main'
/** Story 716: a page saved into a workspace from Main, which one already changing it refuses. */
export const SAVED_FROM_MAIN_HEADER = 'Crombolo-Saved-From-Main'
/** Story 720: beside it, the item of a kind saved, by the name its tree knows it by. */
export const SAVED_ITEM_HEADER = 'Crombolo-Saved-Item'
/** Story 671: a write to Main that skips the workflows covering it. */
export const WITHOUT_APPROVAL_HEADER = 'Crombolo-Without-Approval'
/** Story 672: beside it, an administrator's reason, URI-encoded. */
export const WITHOUT_APPROVAL_REASON_HEADER = 'Crombolo-Without-Approval-Reason'

/** Story 671: the prompt's answer when it is *Publish without approval*. */
export const WITHOUT_APPROVAL = Object.freeze({ withoutApproval: true })

/** Story 672: the prompt's answer when an administrator publishes without approval, saying why. */
export const withReason = (reason) => Object.freeze({ withoutApproval: true, reason })

/** Story 672: the reason typed, ready to send, or undefined while there is none. */
export function reasonGiven(value) {
  const reason = String(value ?? '').trim()
  return reason.length > 0 ? reason : undefined
}

/** Story 672: a write to Main marked to go without approval, with the reason where there is one. */
export function markWithoutApproval(request, answer) {
  request.headers.set(WITHOUT_APPROVAL_HEADER, 'true')
  if (answer?.reason)
    request.headers.set(WITHOUT_APPROVAL_REASON_HEADER, encodeURIComponent(answer.reason))
  return request
}

/** A refusal's body as the prompt reads it: the workflow and the page, or undefined. */
export function coveredOf(status, body) {
  if (status !== 409 || body?.operationStatus !== 'Covered') return undefined
  const covered = body.covered
  if (covered?.mainOnly === true && covered.mayOverride !== true) return undefined
  // Where Main takes changes only from a workspace, nothing is let past: there is no skip to offer.
  if (covered?.workspaceOnly === true)
    return {
      workspaceOnly: true,
      // Story 703: a workflow covering it too is the reason the prompt gives.
      ...(covered.workflow ? { workflow: String(covered.workflow) } : {}),
      page: String(covered.page ?? ''),
      maySkip: false,
      mayOverride: false,
      ...(KIND_WORDS[covered.kind] ? { kind: covered.kind } : {}),
    }
  if (!covered?.workflow) return undefined
  return {
    workflow: String(covered.workflow),
    page: String(covered.page ?? ''),
    maySkip: covered.maySkip === true,
    mayOverride: covered.mayOverride === true,
    ...(covered.mainOnly === true ? { mainOnly: true } : {}),
    ...(KIND_WORDS[covered.kind] ? { kind: covered.kind } : {}),
  }
}

/**
 * What the prompt shows: its title, the reason in its info box (story 703), the name it starts
 * with, whether it offers the skip, and (story 672) whether that asks for a reason, as an
 * administrator's does; `inWorkspace` is false where no workspace takes it.
 */
export const promptModel = (covered) => ({
  title: covered.mainOnly ? PROMPT_WORDS.skip : PROMPT_WORDS.title,
  info: covered.mainOnly
    ? `${PROMPT_WORDS.covers(covered.workflow, covered.kind)}.`
    : PROMPT_WORDS.needsWorkspace(
        covered.workflow
          ? PROMPT_WORDS.covers(covered.workflow, covered.kind)
          : PROMPT_WORDS.workspaceOnly,
      ),
  inWorkspace: covered.mainOnly !== true,
  name: covered.page.trim(),
  maySkip: covered.maySkip === true || covered.mayOverride === true,
  needsReason: covered.maySkip !== true && covered.mayOverride === true,
})

/** The name given, ready to open a workspace with, or undefined while there is none. */
export function nameGiven(value) {
  const name = String(value ?? '').trim()
  return name.length > 0 && name.length <= 255 ? name : undefined
}

const pathOf = (request) =>
  new URL(request.url, globalThis.location?.href ?? 'http://localhost/').pathname

const managementApi = (request) => pathOf(request).includes('/management/api/')

/**
 * Story 684: the back office's own routes that write types and code or settings in Main: the
 * type designer, forms and the settings screens, which a workspace holds as it does pages.
 */
const KIND_ROUTES = /\/crombolo\/api\/(types|forms|seo|synonyms|media-access)(\/|$)/

const ownRoute = (request) => KIND_ROUTES.test(pathOf(request))

/** A request the prompt may send again in a workspace: the Management API's, or such a route's. */
const promptable = (request) => managementApi(request) || ownRoute(request)

/** Whether a request is a write to Main through the Management API, which may be refused. */
export function writesMain(request, chosen) {
  if (!request || request.method === 'GET' || request.method === 'HEAD') return false
  if (chosen?.key && chosen.key !== 'main') return false
  if (request.headers?.get?.(HEADER)) return false
  return promptable(request)
}

/**
 * A replayed answer as the back office's own interceptors leave one: a page just made
 * carries its key in the body, as the client reads it.
 */
export function asTheClientReads(response) {
  const made = response.headers?.get?.('Umb-Generated-Resource')
  if (!made) return response
  return new Response(made, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  })
}

/**
 * The interceptors: a copy of each write to Main is kept as it goes, so a covered refusal
 * can be sent again in the workspace made for it. The switch follows once the back office's
 * own save is done (Save and publish is two calls), and its requests go there meanwhile.
 */
export function coveredPrompt({
  ask,
  open,
  send,
  switchTo,
  chosen,
  settle,
  quietly = (run) => run(),
}) {
  const copies = new WeakMap()
  let moving
  let skipping
  let asking = false
  let tally
  let marking
  let also

  const writes = (request) => request.method !== 'GET' && request.method !== 'HEAD'
  // Story 777: an upload or a validation changes nothing, so a save refused after one is not taken.
  const changes = (request) =>
    writes(request) && !/\/(temporary-file|validate)(\/|$)/.test(pathOf(request))

  const onRequest = (request) => {
    if (moving && promptable(request) && !request.headers.get(HEADER)) {
      request.headers.set(HEADER, moving)
      // Story 720: asked of the first write alone, before the save has changed anything there.
      if (also && changes(request)) {
        for (const [name, value] of also) request.headers.set(name, value)
        also = undefined
      }
      if (tally && changes(request)) tally.wrote = true
    } else if (skipping && writesMain(request, chosen())) markWithoutApproval(request, skipping)
    else if (writesMain(request, chosen())) {
      if (marking) for (const [name, value] of marking) request.headers.set(name, value)
      copies.set(request, request.clone())
    }
    return request
  }

  const onResponse = async (response, request) => {
    if (tally && request && changes(request) && request.headers.get(HEADER) === tally.key) {
      if (response?.ok) tally.saved = true
      else tally.failed = true
    }
    const copy = request ? copies.get(request) : undefined
    if (!copy || response?.status !== 409) return response
    copies.delete(request)
    const body = await response
      .clone()
      .json()
      .catch(() => undefined)
    const covered = coveredOf(response.status, body)
    if (!covered || asking) return response
    asking = true
    try {
      const name = await ask(covered)
      if (!name) return response
      if (name?.withoutApproval === true) {
        markWithoutApproval(copy, name)
        const again = asTheClientReads(await send(copy))
        if (!again.ok) return again
        // Save and publish is two calls: the second skips too.
        skipping = name
        void settle().finally(() => {
          skipping = undefined
        })
        return again
      }
      const opened = await open(name)
      if (!opened?.key) return response
      copy.headers.set(HEADER, opened.key)
      const again = asTheClientReads(await send(copy))
      if (!again.ok) return again
      moving = opened.key
      // Story 792: what the save says once it is answered gives way to where it was saved.
      void quietly(() => settle().then(() => switchTo(opened.key, opened.name ?? name))).finally(
        () => {
          moving = undefined
        },
      )
      return again
    } finally {
      asking = false
    }
  }

  /**
   * Story 703: what `run` writes goes into the workspace `key`; answers whether it wrote
   * anything there, whether a write failed and (story 716) whether one was taken. Story 716:
   * `headers` go with its first write (story 720: a save of a type is more than one).
   */
  const inWorkspace = async (key, run, headers = {}) => {
    moving = key
    also = Object.entries(headers)
    tally = { key, wrote: false, failed: false, saved: false }
    try {
      await run()
    } finally {
      moving = undefined
      also = undefined
    }
    const done = { wrote: tally.wrote, failed: tally.failed, saved: tally.saved }
    tally = undefined
    return done
  }

  /**
   * Story 716: `headers` go with each write to Main `run` makes, as the bottom bar's plain Save
   * and *Publish without approval* ask; a refusal still opens the prompt.
   */
  const marked = async (headers, run) => {
    marking = Object.entries(headers)
    try {
      return await run()
    } finally {
      marking = undefined
    }
  }

  return { onRequest, onResponse, inWorkspace, marked }
}
