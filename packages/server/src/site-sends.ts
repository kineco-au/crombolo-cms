/**
 * What `site().email.send` and `site().http.post` ask for (story 746), and the functions of
 * extensions an action calls (story 750), on the node: held until the work that asked stands, then
 * queued and sent or run in the background, or, off the live site, listed to whoever posted.
 * docs/forms.md, "What a submission does".
 */
import { Outcome, ok } from '@crombolo/core'
import { type Db, keepScratchRecord } from '@crombolo/data'
import { type EntrySent, listIntercepted, type SendAsked, type SendsPort } from '@crombolo/render'
import {
  type BundleFunction,
  type BundleFunctionContext,
  type BundleFunctionResult,
  FUNCTION_TIMEOUT_MS,
} from './bundle-fields.ts'
import type { BundleLog } from './bundles.ts'
import { type EmailAttachment, type EmailPort, emailReady } from './email.ts'
import { htmlToText } from './email-text.ts'
import { keysIn } from './entry-work.ts'
import { inTime } from './extension-fields.ts'
import { heldSends, SENDS_OWNER, type SendToQueue } from './held-sends.ts'
import { logger } from './logging.ts'
import type { MediaFileStore } from './media-files.ts'
import { JobGivenUpError, type JobHandler, type JobInfo, type JobOwner } from './owner-jobs.ts'
import type { Scratch } from './scratch.ts'
import { type HeldEmail, SCRATCH_EMAIL_WORDS, senderWords } from './scratch-members.ts'
import { openSecret, sealSecret, usableSecretKey } from './secrets.ts'
import { siteWriteScope } from './site-content.ts'
import type { KeptFormEntry } from './site-entries.ts'

const log = logger('sends')

export const EMAIL_JOB = 'email.send'
export const POST_JOB = 'http.post'
export const EXTENSION_JOB = 'extension.call'

/** How long after each failed try to try again. */
const RETRY_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000]
const POST_TIMEOUT_MS = 30_000

const NOT_IN_A_RENDER =
  'A page render sends nothing: send from an action, a route, a job or an event.'
const NO_PROVIDER =
  'This site has no e-mail provider, so nothing is sent. Set CROMBOLO_EMAIL_PROVIDER, or `email` in crombolo.config.ts.'

type EmailAsked = Extract<SendAsked, { kind: 'email' }>
type PostAsked = Extract<SendAsked, { kind: 'post' }>
type CallAsked = Extract<SendAsked, { kind: 'call' }>

/** An upload to attach: where the site keeps it, or its bytes where it keeps none. */
type Attached = { name: string } & ({ src: string } | { type: string; data: string })

/** What an e-mail's job carries. */
interface EmailCarried {
  to: string[]
  cc: string[]
  bcc: string[]
  replyTo?: string
  from?: string
  subject: string
  text: string
  html?: string
  attach: Attached[]
}

/** What a post's job carries: where it goes and its headers, which may hold a token, sealed. */
interface PostCarried {
  host: string
  to: string
  sealed: boolean
  body: string
}

/** What a call of an extension's function carries. */
interface CallCarried {
  extension: string
  name: string
  given: unknown
}

/** An entry's plain list: each caption with what was answered. Pure. */
export function entryList({ formName, fields }: EntrySent): string {
  const lines = fields.flatMap(({ caption, values, labels, leftOut }) => {
    if (!values) return []
    const shown = labels ?? values
    return `${caption}: ${
      leftOut ? '(sensitive, not included)' : shown.length > 0 ? shown.join(', ') : '(not answered)'
    }`
  })
  return [formName, '', ...lines].join('\n')
}

/** An entry as a service is told of it. Pure. */
export function entryJson({ form, formName, id, submittedAt, fields }: EntrySent): string {
  const answers = fields.flatMap(({ alias, values, leftOut }) =>
    values && !leftOut ? [[alias, values.length === 1 ? values[0] : values]] : [],
  )
  return JSON.stringify({
    fields: Object.fromEntries(answers),
    form,
    formName,
    entryId: id,
    submittedAt,
  })
}

/** The post's own entry as it was kept: its id, and its uploads by their addresses. */
function asKept(entry: EntrySent, kept: KeptFormEntry | undefined): EntrySent {
  if (!entry.ofPost || !kept) return entry
  const values = new Map(kept.values.map((value) => [value.fieldAlias, value.values]))
  return {
    ...entry,
    id: kept.key,
    fields: entry.fields.map((field) =>
      field.input === 'upload' && !field.leftOut && field.values
        ? { ...field, values: values.get(field.alias) ?? field.values }
        : field,
    ),
  }
}

const namesOf = (entry: EntrySent | undefined): string[] => (entry?.id ? [entry.id] : [])

/** The extensions whose functions an action may call. */
export interface CalledExtensions {
  /** A function that can be called now, or why it cannot. */
  function(extension: string, name: string): BundleFunction | string
  /** An extension's `fetch`, held to the origins it was granted. */
  fetch(extension: string): BundleFunctionContext['fetch']
  log(extension: string): BundleLog
}

export interface SiteSendsDeps {
  db: Db
  /** Absent where the site has no e-mail. */
  email?: EmailPort
  mediaFiles: Pick<MediaFileStore, 'open'>
  /** The site's name and address, for an e-mail's template. */
  site(): Promise<{ name: string; url: string }>
  scratch: Pick<Scratch, 'here'>
  /** Seals the headers a post carries, which may hold a token. */
  secretKey?: string
  /** Absent where none runs. */
  extensions?: CalledExtensions
}

/** Takes what the site's code asks to send, and holds it until the work that asked stands. */
export function createSendsPort(deps: SiteSendsDeps): SendsPort {
  const { db, scratch } = deps
  const key = usableSecretKey(deps.secretKey)

  const attached = async (
    { attach = [] }: EmailAsked,
    entry: EntrySent | undefined,
    kept: KeptFormEntry | undefined,
  ): Promise<Attached[]> => {
    const seen = new Map<string, number>()
    const out: Attached[] = []
    for (const { field, name, file } of attach) {
      const at = seen.get(field) ?? 0
      seen.set(field, at + 1)
      const src = entry?.fields.find(({ alias }) => alias === field)?.values?.[at]
      if (src !== undefined && (!file || kept)) out.push({ name, src })
      else if (file && 'crombolo:file' in file) {
        const { type, data } = file['crombolo:file']
        out.push({ name, type, data })
      } else if (file)
        out.push({
          name,
          type: file.type,
          data: Buffer.from(await file.arrayBuffer()).toString('base64'),
        })
    }
    return out
  }

  const emailOf = (
    asked: EmailAsked,
    entry: EntrySent | undefined,
  ): Omit<EmailCarried, 'attach'> => ({
    to: asked.to,
    cc: asked.cc,
    bcc: asked.bcc,
    ...(asked.replyTo ? { replyTo: asked.replyTo } : {}),
    ...(asked.from ? { from: asked.from } : {}),
    subject: asked.subject,
    text:
      asked.html !== undefined
        ? htmlToText(asked.html)
        : (asked.text ?? (entry ? entryList(entry) : '')),
    ...(asked.html !== undefined ? { html: asked.html } : {}),
  })

  /** Kept with the visit, for its card to open; in a job, which is no visit's, only listed. */
  const listEmail = async (
    asked: EmailAsked,
    entry: EntrySent | undefined,
    kept: KeptFormEntry | undefined,
  ) => {
    const { to, subject, text, html, from } = emailOf(asked, entry)
    const of = [...new Set([...namesOf(entry), ...(kept ? [kept.key] : [])])]
    const held: HeldEmail = {
      from: from ?? senderWords(deps.email?.from, (await deps.site()).name),
      to: to.join(', '),
      subject,
      text,
      ...(html !== undefined ? { html } : {}),
      ...(of.length > 0 ? { entries: of } : {}),
    }
    const place = scratch.here(true)
    const id = crypto.randomUUID()
    if (place) await keepScratchRecord(db, place, { kind: 'email', key: id, data: held })
    listIntercepted({
      does: SCRATCH_EMAIL_WORDS,
      shows: `To ${held.to}, ${subject}`,
      ...(place ? { email: { id, from: held.from, to: held.to, subject } } : {}),
    })
  }

  const settleEmail =
    (asked: EmailAsked, queuedBy: string) =>
    async (kept: KeptFormEntry | undefined): Promise<SendToQueue | undefined> => {
      const its = kept?.intercepted === asked.intercepted ? kept : undefined
      const entry = asked.entry && asKept(asked.entry, its)
      if (asked.intercepted) return void (await listEmail(asked, entry, kept))
      const payload: EmailCarried = {
        ...emailOf(asked, entry),
        attach: await attached(asked, entry, asked.entry?.ofPost ? its : undefined),
      }
      return { name: EMAIL_JOB, payload, queuedBy, names: namesOf(entry) }
    }

  const settlePost =
    (asked: PostAsked, queuedBy: string) =>
    async (kept: KeptFormEntry | undefined): Promise<SendToQueue | undefined> => {
      const its = kept?.intercepted === asked.intercepted ? kept : undefined
      const body = asked.entry ? entryJson(asKept(asked.entry, its)) : (asked.json ?? 'null')
      const { host } = new URL(asked.url)
      if (asked.intercepted) return void listIntercepted({ does: `Post to ${host}`, shows: body })
      const to = JSON.stringify({ url: asked.url, headers: asked.headers })
      const payload: PostCarried = {
        host,
        to: key ? sealSecret(to, key) : to,
        sealed: key !== undefined,
        body,
      }
      return { name: POST_JOB, payload, queuedBy, names: keysIn(body) }
    }

  const settleCall =
    (asked: CallAsked, queuedBy: string) =>
    async (kept: KeptFormEntry | undefined): Promise<SendToQueue | undefined> => {
      const its = kept?.intercepted === asked.intercepted ? kept : undefined
      const { extension, name, mark, entries } = asked
      const given: unknown = JSON.parse(asked.json, (_key, value) => {
        const entry = entries[(value as Record<string, number> | null)?.[mark] ?? -1]
        return entry ? JSON.parse(entryJson(asKept(entry, its))) : value
      })
      if (asked.intercepted)
        return void listIntercepted({
          does: `${extension}.${name}`,
          shows: JSON.stringify(given),
        })
      const payload: CallCarried = { extension, name, given }
      return { name: EXTENSION_JOB, payload, queuedBy, names: keysIn(JSON.stringify(given)) }
    }

  return async (asked) => {
    const scope = siteWriteScope()
    const held = heldSends()
    if (!scope || !held) return Outcome.forbidden(NOT_IN_A_RENDER)
    if (asked.kind === 'undrawn') {
      log.error('An e-mail asked for by the {by} was not sent: {error}', {
        by: scope.via,
        error: asked.message,
      })
      return ok({})
    }
    if (asked.kind === 'call') {
      const found = deps.extensions?.function(asked.extension, asked.name)
      if (typeof found !== 'function')
        return Outcome.notFound(
          `\`${asked.extension}.${asked.name}\` cannot be called: ${found ?? 'no extension runs here'}.`,
        )
    }
    // One tried from a test or the command line sends nothing, so needs no provider.
    if (
      asked.kind !== 'call' &&
      asked.kind !== 'post' &&
      !emailReady(deps.email) &&
      !scratch.here(false)?.held
    )
      return Outcome.unprocessableContent([], NO_PROVIDER)
    if (asked.kind === 'ready') return ok({ site: await deps.site() })
    const added = held.add(
      asked.kind === 'email'
        ? settleEmail(asked, scope.via)
        : asked.kind === 'call'
          ? settleCall(asked, scope.via)
          : settlePost(asked, scope.via),
    )
    if (added) return ok({})
    log.warning('The {by} asked to send something after it had been answered, so it is not sent', {
      by: scope.via,
    })
    return Outcome.forbidden('This was asked for after its work had been answered: `await` it.')
  }
}

// ------------------------------------------------------------------ sending

const answered = (whose: string, status: number) => `${whose} answered ${status}.`
/** A 4xx says that sending the same again will not help. */
const forGood = (status: number) => status >= 300 && status < 500

async function sendEmail(carried: EmailCarried, deps: SiteSendsDeps): Promise<void> {
  if (!emailReady(deps.email)) throw new JobGivenUpError(NO_PROVIDER)
  const attachments: EmailAttachment[] = []
  for (const one of carried.attach) {
    if ('data' in one) {
      const bytes = new Uint8Array(Buffer.from(one.data, 'base64'))
      attachments.push({ filename: one.name, contentType: one.type, bytes })
      continue
    }
    try {
      const file = await deps.mediaFiles.open(one.src)
      if (!file) continue
      const { contentType } = file
      attachments.push({ filename: one.name, contentType, bytes: await file.bytes() })
    } catch {
      throw new Error('An upload to attach could not be read.')
    }
  }
  const all = (list: readonly string[]) => list.map((email) => ({ email }))
  let status: number | undefined
  try {
    const result = await deps.email.send({
      to: all(carried.to),
      ...(carried.cc.length > 0 ? { cc: all(carried.cc) } : {}),
      ...(carried.bcc.length > 0 ? { bcc: all(carried.bcc) } : {}),
      ...(carried.replyTo ? { replyTo: { email: carried.replyTo } } : {}),
      ...(carried.from ? { from: { email: carried.from } } : {}),
      subject: carried.subject,
      text: carried.text,
      ...(carried.html !== undefined ? { html: carried.html } : {}),
      ...(attachments.length > 0 ? { attachments } : {}),
    })
    if (result.ok) return
    // What it said may quote the message, so only its status is kept.
    status = result.status
  } catch {}
  if (status === undefined)
    throw new Error('The e-mail provider could not be reached, or did not take it.')
  const words = `${answered('The e-mail provider', status)}${
    status === 401 || status === 403 ? ' Check its key and the sender.' : ''
  }`
  // 429 is a provider asking to be sent less at once.
  throw forGood(status) && status !== 429 ? new JobGivenUpError(words) : new Error(words)
}

async function sendPost(carried: PostCarried, deps: SiteSendsDeps): Promise<void> {
  const { host } = carried
  let to: { url: string; headers: Record<string, string> }
  try {
    const key = usableSecretKey(deps.secretKey)
    if (carried.sealed && !key) throw new Error('no key')
    to = JSON.parse(carried.sealed ? openSecret(carried.to, key as string) : carried.to)
  } catch {
    throw new JobGivenUpError(
      `Where to send this on ${host} cannot be read with this server's CROMBOLO_SECRET_KEY.`,
    )
  }
  let status: number
  try {
    const response = await fetch(to.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...to.headers },
      body: carried.body,
      redirect: 'manual',
      signal: AbortSignal.timeout(POST_TIMEOUT_MS),
    })
    status = response.status
    await response.body?.cancel()
  } catch {
    throw new Error(`${host} could not be reached, or did not answer in time.`)
  }
  if (status >= 200 && status < 300) return
  throw forGood(status)
    ? new JobGivenUpError(answered(host, status))
    : new Error(answered(host, status))
}

const MOST_SAID = 300

/** Runs an extension's function, given what a handler of a form was. */
async function callExtension(
  { extension, name, given }: CallCarried,
  deps: SiteSendsDeps,
  job: JobInfo,
): Promise<void> {
  const found = deps.extensions?.function(extension, name) ?? 'no extension runs here'
  // Off for now, or being upgraded, as well as gone: worth trying again.
  if (typeof found === 'string') throw new Error(`Not called: ${found}.`)
  const { fetch: out, log: logOf } = deps.extensions as CalledExtensions
  const stop = new AbortController()
  const abort = () => stop.abort()
  const timer = setTimeout(abort, FUNCTION_TIMEOUT_MS)
  job.signal.addEventListener('abort', abort, { once: true })
  let result: BundleFunctionResult
  try {
    const { info, warn, error } = logOf(extension)
    const reach = out(extension)
    result = await inTime(FUNCTION_TIMEOUT_MS + 5_000, () =>
      found(given, {
        fetch: (input, init) => reach(input, { signal: stop.signal, ...init }),
        sendEmail: async (message) =>
          emailReady(deps.email)
            ? deps.email.send(message)
            : { ok: false, error: 'This site has no e-mail set up.' },
        log: { info, warn, error },
        signal: stop.signal,
        attempt: job.attempt,
      }),
    )
  } finally {
    clearTimeout(timer)
    job.signal.removeEventListener('abort', abort)
  }
  if (result?.ok !== false) return
  const said = String(result.error).slice(0, MOST_SAID)
  throw result.retry === false ? new JobGivenUpError(said) : new Error(said)
}

/** The jobs that send, tried five times, 1, 5, 15 and 60 minutes apart. */
export function sendsOwner(deps: SiteSendsDeps): JobOwner {
  return {
    id: SENDS_OWNER,
    handlers: new Map<string, JobHandler>([
      [EMAIL_JOB, (carried: EmailCarried) => sendEmail(carried, deps)],
      [POST_JOB, (carried: PostCarried) => sendPost(carried, deps)],
      [
        EXTENSION_JOB,
        (carried: CallCarried, { job }: { job: JobInfo }) => callExtension(carried, deps, job),
      ],
    ]),
    schedules: [],
    context: () => ({}),
    on: () => true,
    retryMs: (attempts) => RETRY_MS[Math.min(attempts, RETRY_MS.length) - 1] as number,
    forgets: true,
  }
}
