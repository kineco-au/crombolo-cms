/**
 * Story 789: what a refusal for a scheduled workspace's sake asks (`scheduled-prompt.js`), and the
 * request sent again with the answer: gone ahead with, or each conflict settled. Pure but for what
 * it is given to ask and send with.
 */

export const SCHEDULED_PROMPT_WORDS = {
  publish: 'Publish anyway',
  save: 'Save anyway',
  scheduleAnyway: 'Schedule anyway',
  cancel: 'Cancel',
  goesLive: 'Goes live',
}

export const ACCEPT_HEADER = 'Crombolo-Accept'
const ACCEPTED = 'scheduled'

/**
 * What is sent to publish, or give a time to, a workspace or a release: with each conflict's
 * answer, and `ahead` once the reader goes ahead of what is scheduled. Pure.
 *
 * @param {object} body
 * @param {boolean} [ahead]
 * @param {Record<string, string>} [headers] beside it
 * @returns {{ body: object, headers?: Record<string, string> }}
 */
export const aheadWith = (body, ahead = false, headers) => ({
  body,
  ...(ahead || headers
    ? { headers: { ...headers, ...(ahead ? { [ACCEPT_HEADER]: ACCEPTED } : {}) } }
    : {}),
})

const NEAR_MS = 330 * 86_400_000

/**
 * "4 January", with its year where that is not the nearest one.
 *
 * @param {string} iso
 * @param {number} [now]
 * @param {string} [timeZone]
 */
export const dayWords = (iso, now = Date.now(), timeZone = undefined) =>
  new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    ...(Math.abs(new Date(iso).getTime() - now) < NEAR_MS ? {} : { year: 'numeric' }),
    ...(timeZone ? { timeZone } : {}),
  }).format(new Date(iso))

const who = (change) => change.workspace?.name ?? change.by
const does = (change) => (change.published ? 'changed' : 'changes')
const each = (words) => [...new Set(words)].join(', ')
const itemWords = (item) => (item.what ? `${item.name}: ${item.what}` : item.name)

/**
 * "Spring sale changes this on 4 January".
 *
 * @param {any} change
 * @param {number} [now]
 * @param {string} [timeZone]
 */
export const thisWords = (change, now, timeZone) =>
  `${who(change)} ${does(change)} this on ${dayWords(change.at, now, timeZone)}`

/**
 * "Spring sale changes these on 4 January: Prices, Opening hours".
 *
 * @param {any} change
 * @param {number} [now]
 * @param {string} [timeZone]
 */
export const theseWords = (change, now, timeZone) =>
  `${who(change)} ${does(change)} these on ${dayWords(change.at, now, timeZone)}: ${each(change.items.map((item) => item.name))}`

/**
 * What a change in Main asks: titled by the first in the way, naming what, then any other.
 *
 * @param {any[]} changes
 * @param {boolean} publishing
 * @param {number} [now]
 * @param {string} [timeZone]
 */
export const changeModel = (changes, publishing, now, timeZone) => ({
  title: thisWords(changes[0], now, timeZone),
  lines: [
    each(changes[0].items.map(itemWords)),
    ...changes
      .slice(1)
      .map((c) => `${thisWords(c, now, timeZone)}: ${each(c.items.map(itemWords))}`),
  ],
  go: publishing ? SCHEDULED_PROMPT_WORDS.publish : SCHEDULED_PROMPT_WORDS.save,
})

/** How a value reads beside the other's. */
export const valueWords = (conflict, value) =>
  conflict.field === '@deleted'
    ? value
      ? 'Deleted'
      : 'Not deleted'
    : conflict.field === '@published'
      ? value
        ? 'Published'
        : 'Not published'
      : value === null || value === undefined || value === ''
        ? '(empty)'
        : typeof value === 'string'
          ? value
          : JSON.stringify(value)

const unseen = (conflict) => `You may not see "${conflict.name}".`

/**
 * Each conflict as its two choices, its own first and chosen.
 *
 * @param {any[]} conflicts
 * @param {{ name: string, at: string }} own
 * @param {number} [now]
 * @param {string} [timeZone]
 */
export function settleModel(conflicts, own, now, timeZone) {
  const others = [...new Set(conflicts.map((c) => who(c.with)))]
  return {
    title: `${conflicts.length} conflict${conflicts.length === 1 ? '' : 's'} with ${others.join(', ')}`,
    conflicts: conflicts.map((c) => ({
      id: c.id,
      name: c.name,
      what: c.what ?? '',
      file: c.kind === 'file',
      choices: [
        {
          take: 'mine',
          name: own.name,
          at: own.at,
          value: c.hidden ? unseen(c) : valueWords(c, c.mine),
        },
        {
          take: 'theirs',
          name: who(c.with),
          at: c.with.at,
          // Not theirs to read where they may not open it.
          value: c.hidden ? unseen(c) : 'theirs' in c ? valueWords(c, c.theirs) : '',
        },
      ].map((choice) => ({
        ...choice,
        when: `${SCHEDULED_PROMPT_WORDS.goesLive} ${dayWords(choice.at, now, timeZone)}`,
      })),
    })),
  }
}

const OWN_API = /\/(crombolo\/api|management\/api)\//
const PUBLISHES =
  /\/(publish|publish-with-descendants|unpublish|update-and-publish|create-and-publish|approve)(\/|$)|\/api\/publishing\//
/** Asked and answered in *Scheduling* (`workspace-scheduling.js`), where each is published. */
const IN_SCHEDULING = /\/api\/(workspaces|releases)\/[^/]+\/(publish|send)$/

/** Whether a request may write to Main; an upload goes nowhere until what uses it is saved. */
export const mayWrite = (method, path) =>
  method !== 'GET' &&
  method !== 'HEAD' &&
  OWN_API.test(path) &&
  !/\/(temporary-file|validate)(\/|$)/.test(path) &&
  !IN_SCHEDULING.test(path)

const sameOnes = (changes) => changes.map((c) => `${c.workspace?.key ?? c.by}|${c.at}`)

/**
 * `fetch` with a refusal asked about: `askChange(changes, publishing)` answers whether to go
 * ahead. Cancelled, the refusal is left as it came. What was gone ahead with once is not asked
 * again while the same save goes on, until `settled`.
 */
export function askingFetch({ send, askChange, settled }) {
  let going = new Set()
  let asking = Promise.resolve()
  const oneAtATime = (question) => {
    const next = asking.then(question, question)
    asking = next.catch(() => {})
    return next
  }

  return async (input, init) => {
    const method = String(init?.method ?? input?.method ?? 'GET').toUpperCase()
    const { pathname } = new URL(
      input?.url ?? input,
      globalThis.location?.href ?? 'http://localhost/',
    )
    if (!mayWrite(method, pathname)) return send(input, init)
    // As it came, so what waits for a sign-in or a connection can send it again.
    const copy = input instanceof Request ? input.clone() : undefined
    const response = await send(input, init)
    if (response.status !== 409) return response
    const headers = new Headers(init?.headers ?? copy?.headers)
    if (headers.get(ACCEPT_HEADER) === ACCEPTED) return response
    const body = await response
      .clone()
      .json()
      .catch(() => undefined)
    if (body?.operationStatus !== 'ScheduledChange' || !(body.scheduled?.length > 0))
      return response
    const changes = body.scheduled
    const go = await oneAtATime(async () =>
      sameOnes(changes).every((one) => going.has(one))
        ? true
        : askChange(changes, PUBLISHES.test(pathname)),
    )
    if (!go) return response
    going = new Set([...going, ...sameOnes(changes)])
    const mine = going
    headers.set(ACCEPT_HEADER, ACCEPTED)
    const answered = await (copy
      ? send(new Request(copy, { headers }), undefined)
      : send(input, { ...init, headers }))
    void settled().then(() => {
      if (going === mine) going = new Set()
    })
    return answered
  }
}
