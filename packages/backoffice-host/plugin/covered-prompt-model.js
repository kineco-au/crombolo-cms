/**
 * Story 669: what the covered prompt decides (`covered-prompt.js`), with nothing of the page
 * itself, so each part is tested on its own. A write to Main the server refuses as covered
 * (`operationStatus: 'Covered'`) asks for a workspace; the same request is sent there.
 */

export const PROMPT_WORDS = {
  covers: (workflow) => `${workflow} covers this page`,
  name: 'Workspace',
  create: 'Create workspace',
  cancel: 'Cancel',
}

const HEADER = 'Crombolo-Workspace'

/** A refusal's body as the prompt reads it: the workflow and the page, or undefined. */
export function coveredOf(status, body) {
  if (status !== 409 || body?.operationStatus !== 'Covered') return undefined
  const covered = body.covered
  if (!covered?.workflow) return undefined
  return { workflow: String(covered.workflow), page: String(covered.page ?? '') }
}

/** What the prompt shows: its title, and the name it starts with. */
export const promptModel = (covered) => ({
  title: PROMPT_WORDS.covers(covered.workflow),
  name: covered.page.trim(),
})

/** The name given, ready to open a workspace with, or undefined while there is none. */
export function nameGiven(value) {
  const name = String(value ?? '').trim()
  return name.length > 0 && name.length <= 255 ? name : undefined
}

const managementApi = (request) =>
  new URL(request.url, globalThis.location?.href ?? 'http://localhost/').pathname.includes(
    '/management/api/',
  )

/** Whether a request is a write to Main through the Management API, which may be refused. */
export function writesMain(request, chosen) {
  if (!request || request.method === 'GET' || request.method === 'HEAD') return false
  if (chosen?.key && chosen.key !== 'main') return false
  if (request.headers?.get?.(HEADER)) return false
  return managementApi(request)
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
export function coveredPrompt({ ask, open, send, switchTo, chosen, settle }) {
  const copies = new WeakMap()
  let moving
  let asking = false

  const onRequest = (request) => {
    if (moving && managementApi(request) && !request.headers.get(HEADER))
      request.headers.set(HEADER, moving)
    else if (writesMain(request, chosen())) copies.set(request, request.clone())
    return request
  }

  const onResponse = async (response, request) => {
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
      const opened = await open(name)
      if (!opened?.key) return response
      copy.headers.set(HEADER, opened.key)
      const again = asTheClientReads(await send(copy))
      if (!again.ok) return again
      moving = opened.key
      void settle()
        .then(() => switchTo(opened.key))
        .finally(() => {
          moving = undefined
        })
      return again
    } finally {
      asking = false
    }
  }

  return { onRequest, onResponse }
}
