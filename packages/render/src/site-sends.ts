/**
 * `site().email`, `site().http` (story 746) and `site().extension()` (story 750): an e-mail, a post
 * to an address or an extension's function, asked for in one call from an action, a route, a job or
 * an event handler, and sent or run once that has finished.
 * This is the side the site's code calls: it checks what it was given, lays an entry out, draws
 * an e-mail's template and settles whether to intercept, wherever the code runs; a port sends.
 * docs/forms.md, "What a submission does".
 */
import {
  type FormInput,
  isValidEmail,
  Outcome,
  ok,
  type Result,
  type SchemaForm,
  type SchemaFormField,
} from '@crombolo/core'
import type { EmailField, EmailProps, EmailRenderResult } from './email.ts'
import type { PostedEntry } from './form-action.ts'
import { interceptsHere } from './interceptable.ts'
import type { StoredEntry } from './site-entries.ts'
import { type CarriedFile, carried } from './visit-scratch.ts'

/** An entry to send: a form's action's own, or one `site().entries.store` or `accept()` answered. */
// biome-ignore lint/suspicious/noExplicitAny: an entry of any type
export type EntryToSend = PostedEntry<any> | StoredEntry<any>

interface EmailParts {
  /** An address, or a list of them. */
  to: string | readonly string[]
  subject: string
  cc?: string | readonly string[]
  bcc?: string | readonly string[]
  replyTo?: string
  /** The sender, in place of the one the site's e-mail is set up with. */
  from?: string
  /** Attaches the entry's uploads. */
  attachUploads?: boolean
  /** Sends the answers marked sensitive too, which are left out without it. */
  includeSensitive?: boolean
}

/** An e-mail to send: a template's, the text given, or an entry's plain list. */
export type EmailToSend = EmailParts &
  (
    | {
        /** A component under `components/`, by its path: `emails/receipt`. */
        template: string
        /** What the template is given, beside what an entry gives it. */
        props?: object
        entry?: EntryToSend
        body?: undefined
      }
    | { body: string; entry?: EntryToSend; template?: undefined; props?: undefined }
    | { entry: EntryToSend; body?: undefined; template?: undefined; props?: undefined }
  )

/** Said of what was asked for: it is sent in the background, once the work that asked has finished. */
export type SendAnswer = Promise<Result<undefined, 400 | 403 | 422>>

/** The site's e-mail, through the provider it is set up with. */
export interface SiteEmail {
  send(message: EmailToSend): SendAnswer
}

/** Tells another service something; asking one something is `fetch`'s. */
export interface SiteHttp {
  /** Posts values as JSON, or an entry: its form, id, when it was sent and its answers. */
  post(
    url: string,
    body: unknown,
    options?: { headers?: Readonly<Record<string, string>>; includeSensitive?: boolean },
  ): SendAnswer
}

/**
 * A function an extension offers: given plain data, or an entry, and run in the background once
 * the work that asked has finished. `notFound` for one it cannot call.
 */
export type ExtensionFunction = (
  given?: unknown,
  options?: { includeSensitive?: boolean },
) => Promise<Result<undefined, 400 | 403 | 404 | 422>>

/** An extension's functions, by name: `site().extension('acme-crm').handoff({ … })`. */
export interface SiteExtension {
  readonly [name: string]: ExtensionFunction
}

/** One field of an entry, as it may be sent. */
export interface EntrySentField {
  alias: string
  caption: string
  input: FormInput
  sensitive: boolean
  /** As it is stored, a choice by its value; undefined for one the visitor was not asked. */
  values?: string[]
  /** What the visitor saw for each value, for a choice from a source. */
  labels?: string[]
  /** Sensitive, and not asked for: `values` is empty. */
  leftOut?: true
}

/** An entry as it is sent: plain, and never a password. */
export interface EntrySent {
  /** The form's alias, or what the entry was stored under. */
  form: string
  formName: string
  /** Null for one that is not stored. */
  id: string | null
  /** ISO. */
  submittedAt: string
  fields: EntrySentField[]
  /** The entry of the post being answered: once accepted, it is sent with its id and its uploads' addresses. */
  ofPost?: true
}

/** What an entry says of itself to a call that sends it. */
export interface EntrySaid extends EntrySent {
  /** Its uploads, where the code still holds them. */
  files?: ReadonlyArray<[field: string, file: File]>
}

const SAID = Symbol.for('crombolo.entry-said')

/** Has an entry say, to a call that sends it, what a copy or its JSON does not. */
export function sayEntry<E extends object>(entry: E, said: () => EntrySaid): E {
  return Object.defineProperty(entry, SAID, { value: said })
}

const saidOf = (entry: unknown): EntrySaid | undefined =>
  typeof entry === 'object' && entry !== null
    ? (entry as { [SAID]?: () => EntrySaid })[SAID]?.()
    : undefined

/** What crosses to whoever sends. */
export type SendAsked =
  /** Whether an e-mail can be sent from here, before its template is drawn. */
  | { kind: 'ready'; intercepted: boolean }
  /** A template that could not be drawn, for the log. */
  | { kind: 'undrawn'; message: string }
  | {
      kind: 'email'
      intercepted: boolean
      to: string[]
      cc: string[]
      bcc: string[]
      replyTo?: string
      from?: string
      subject: string
      /** The body, or the template drawn; neither for an entry's plain list. */
      text?: string
      html?: string
      entry?: EntrySent
      /** The uploads to attach; `file` where the code still holds it, else the entry's address of it. */
      attach?: Array<{ field: string; name: string; file?: File | CarriedFile }>
    }
  | {
      kind: 'post'
      intercepted: boolean
      url: string
      headers: Record<string, string>
      /** JSON, or an entry in its place. */
      json?: string
      entry?: EntrySent
    }
  | {
      kind: 'call'
      intercepted: boolean
      extension: string
      name: string
      /** What it is given, as JSON, with each entry in it a mark: `{ [mark]: 0 }`. */
      json: string
      mark: string
      entries: EntrySent[]
    }

/** Takes what is asked for: here, or on the node a workspace's process belongs to. */
export type SendsPort = (
  asked: SendAsked,
) => Promise<Result<{ site?: { name: string; url: string } }, 403 | 404 | 422>>

/** Draws an e-mail's template in the views the calling code is of. */
export type DrawEmail = (
  alias: string,
  props: Omit<EmailProps, 'signal'>,
) => Promise<EmailRenderResult>

const PORT = Symbol.for('crombolo.sends-port')

/** The port `site().email` sends through, for a workspace's process to reach. */
export const sendsPortOf = (email: SiteEmail): SendsPort | undefined =>
  (email as { [PORT]?: SendsPort })[PORT]

/** What is asked for with its files carried by their bytes, to cross to another process. */
export const carriedSend = async (asked: SendAsked): Promise<SendAsked> =>
  (await carried(asked)) as SendAsked

const WHOLE_ENTRY =
  'An entry is sent as its action, `accept()` or `site().entries.store` gave it, not a copy of it.'

/** The entry as it may be sent: a sensitive answer only where it is asked for. */
function sendable(said: EntrySaid, includeSensitive: boolean): EntrySent {
  const { files: _, ...rest } = said
  return {
    ...rest,
    fields: said.fields.map((field) =>
      field.sensitive && !includeSensitive
        ? {
            alias: field.alias,
            caption: field.caption,
            input: field.input,
            sensitive: true,
            ...(field.values ? { values: [] } : {}),
            leftOut: true as const,
          }
        : field,
    ),
  }
}

/** The uploads to attach, none of a field that is left out. */
function uploadsOf(said: EntrySaid, entry: EntrySent) {
  return entry.fields
    .filter(({ input, leftOut }) => input === 'upload' && !leftOut)
    .flatMap(({ alias, values = [] }) => {
      const files = (said.files ?? []).flatMap(([field, file]) => (field === alias ? [file] : []))
      return values.map((value, at) => {
        const file = files[at]
        return {
          field: alias,
          name: file?.name ?? value.split('/').at(-1) ?? 'attachment',
          ...(file ? { file } : {}),
        }
      })
    })
}

/** The older forms' name for each kind of input, which an e-mail's template reads as `type`. */
const FIELD_TYPE: Record<FormInput, string> = {
  text: 'shortAnswer',
  textarea: 'longAnswer',
  email: 'email',
  number: 'number',
  date: 'date',
  checkbox: 'checkbox',
  dropdown: 'dropdown',
  radios: 'singleChoice',
  checkboxes: 'multipleChoice',
  upload: 'fileUpload',
  password: 'shortAnswer',
}

/** The form an e-mail's template is given for an entry: its fields, on one page. Pure. */
function formOf(entry: EntrySent): SchemaForm {
  const fields = entry.fields.map(
    ({ alias, caption, input, sensitive }): SchemaFormField => ({
      alias,
      type: FIELD_TYPE[input],
      caption,
      mandatory: false,
      sensitive,
      values: [],
      accept: [],
    }),
  )
  return {
    alias: entry.form,
    name: entry.formName,
    storeEntries: true,
    requiresApproval: false,
    honeypot: true,
    pages: [{ groups: [{ columns: 1, fields }] }],
    handlers: [],
  }
}

/** What an e-mail's template is given of an entry. Pure. */
function entryProps(entry: EntrySent): Pick<EmailProps, 'form' | 'fields' | 'value' | 'entry'> {
  const fields = entry.fields.map((field): EmailField => {
    const values = field.labels ?? field.values ?? []
    return {
      alias: field.alias,
      caption: field.caption,
      type: FIELD_TYPE[field.input],
      values,
      answered: values.length > 0,
      sensitive: field.sensitive,
      leftOut: field.leftOut === true,
    }
  })
  return {
    form: formOf(entry),
    fields,
    value: (alias) =>
      (
        fields.find((field) => field.alias.toLowerCase() === alias.toLowerCase())?.values ?? []
      ).join(', '),
    entry: { id: entry.id, submittedAt: new Date(entry.submittedAt) },
  }
}

const listOf = (given: unknown): unknown[] =>
  given === undefined || given === null ? [] : Array.isArray(given) ? given : [given]

/** The addresses given, or why they cannot be sent to, without saying what they are. */
function addresses(name: string, given: unknown): string[] | Outcome<422> {
  const list = listOf(given).map((one) => (typeof one === 'string' ? one.trim() : one))
  return list.every((one): one is string => typeof one === 'string' && isValidEmail(one))
    ? list
    : Outcome.unprocessableContent([], `An e-mail's "${name}" is an address, or a list of them.`)
}

/** What is read of any object, and so is no function's name. */
const NO_FUNCTION = new Set(['then', 'toJSON', 'constructor', 'toString', 'valueOf'])

/**
 * What a function is given, as JSON: an entry anywhere in it stands as a mark, for what may be
 * sent of it to take its place; undefined for what is no plain data.
 */
function givenJson(given: unknown, includeSensitive: boolean) {
  const mark = crypto.randomUUID()
  const entries: EntrySent[] = []
  try {
    const json = JSON.stringify(
      given ?? null,
      function (this: Record<string, unknown>, key, value) {
        const raw = this[key]
        if (raw instanceof Blob || raw instanceof FormData || raw instanceof ReadableStream)
          throw new TypeError('no plain data')
        const said = saidOf(raw)
        return said ? { [mark]: entries.push(sendable(said, includeSensitive)) - 1 } : value
      },
    )
    return json === undefined ? undefined : { json, mark, entries }
  } catch {
    return undefined
  }
}

/** `site().email`, `site().http` and `site().extension()` over what sends. */
export function siteSends(
  port: SendsPort,
  draw?: DrawEmail,
): { email: SiteEmail; http: SiteHttp; extension: (id: string) => SiteExtension } {
  /** The template drawn as the call is made, so that its props may be anything. */
  const drawn = async (
    template: string,
    props: object | undefined,
    entry: EntrySent | undefined,
    subject: string,
    site: { name: string; url: string },
  ): Promise<string | Outcome<422>> => {
    const given = { ...props, ...(entry ? entryProps(entry) : {}), site, subject }
    const result: EmailRenderResult = draw
      ? await draw(template, given as Omit<EmailProps, 'signal'>)
      : { status: 'missing' }
    if (result.status === 'ok') return result.html
    await port({
      kind: 'undrawn',
      message:
        result.status === 'missing'
          ? `There is no e-mail template '${template}': no components/${template}.tsx in the views this node serves.`
          : result.message,
    })
    return Outcome.unprocessableContent(
      [],
      `The e-mail template "${template}" could not be drawn, so nothing is sent.`,
    )
  }

  const send = async (message: EmailToSend): SendAnswer => {
    if (typeof message !== 'object' || message === null)
      return Outcome.badRequest(
        'An e-mail is `{ to, subject }`, with a template, a body or an entry.',
      )
    const { template, props, body, attachUploads } = message
    const subject =
      typeof message.subject === 'string' ? message.subject.replace(/\s+/g, ' ').trim() : ''
    if (!subject) return Outcome.badRequest('An e-mail has a `subject`.')
    const said = saidOf(message.entry)
    if (message.entry !== undefined && !said) return Outcome.badRequest(WHOLE_ENTRY)
    if (template !== undefined && body !== undefined)
      return Outcome.badRequest('An e-mail’s template writes its body: give one or the other.')
    if (!said && template === undefined && (typeof body !== 'string' || !body.trim()))
      return Outcome.badRequest('An e-mail is given a `template`, a `body` or an `entry` to list.')
    if (attachUploads && !said)
      return Outcome.badRequest('`attachUploads` attaches an entry’s uploads: give the `entry`.')

    const lists: Record<'to' | 'cc' | 'bcc' | 'replyTo' | 'from', string[]> = {
      to: [],
      cc: [],
      bcc: [],
      replyTo: [],
      from: [],
    }
    for (const name of Object.keys(lists) as Array<keyof typeof lists>) {
      const list = addresses(name, message[name])
      if (!Array.isArray(list)) return list
      lists[name] = list
    }
    if (lists.to.length === 0)
      return Outcome.unprocessableContent([], 'An e-mail has a `to`, and this one is empty.')

    const intercepted = await interceptsHere()
    const ready = await port({ kind: 'ready', intercepted })
    if (!ready.isOk()) return ready as Outcome<403 | 422>
    const entry = said && sendable(said, message.includeSensitive === true)
    let html: string | undefined
    if (template !== undefined) {
      const made = await drawn(
        String(template),
        props,
        entry,
        subject,
        ready.value.site ?? { name: '', url: '' },
      )
      if (typeof made !== 'string') return made
      html = made
    }
    const attach = attachUploads && said && entry ? uploadsOf(said, entry) : []
    const taken = await port({
      kind: 'email',
      intercepted,
      to: lists.to,
      cc: lists.cc,
      bcc: lists.bcc,
      ...(lists.replyTo[0] ? { replyTo: lists.replyTo[0] } : {}),
      ...(lists.from[0] ? { from: lists.from[0] } : {}),
      subject,
      ...(html !== undefined ? { html } : body !== undefined ? { text: String(body) } : {}),
      ...(entry ? { entry } : {}),
      ...(attach.length > 0 ? { attach } : {}),
    })
    return taken.isOk() ? ok(undefined) : (taken as Outcome<403 | 422>)
  }

  const post: SiteHttp['post'] = async (url, body, options = {}) => {
    const address = typeof url === 'string' && URL.canParse(url) ? new URL(url) : undefined
    if (!address || !/^https?:$/.test(address.protocol))
      return Outcome.badRequest('`site().http.post` is given a web address, http:// or https://.')
    let headers: Record<string, string>
    try {
      headers = Object.fromEntries(new Headers({ ...options.headers }).entries())
    } catch {
      return Outcome.badRequest('`site().http.post` was given a header that cannot be sent.')
    }
    const said = saidOf(body)
    let json: string | undefined
    if (!said) {
      try {
        json = body instanceof FormData || body instanceof Blob ? undefined : JSON.stringify(body)
      } catch {}
      if (json === undefined)
        return Outcome.badRequest(
          '`site().http.post` sends an entry, or values as JSON, and was given neither.',
        )
    }
    const taken = await port({
      kind: 'post',
      intercepted: await interceptsHere(),
      url,
      headers,
      ...(json === undefined ? {} : { json }),
      ...(said ? { entry: sendable(said, options.includeSensitive === true) } : {}),
    })
    return taken.isOk() ? ok(undefined) : (taken as Outcome<403 | 422>)
  }

  const extension = (id: string): SiteExtension =>
    new Proxy({} as Record<string, ExtensionFunction>, {
      get(_target, name) {
        if (typeof name !== 'string' || NO_FUNCTION.has(name)) return undefined
        const call: ExtensionFunction = async (given, options = {}) => {
          const plain = givenJson(given, options.includeSensitive === true)
          if (!plain)
            return Outcome.badRequest(
              `\`site().extension('${id}').${name}\` is given an entry or plain data, and was given neither.`,
            )
          const intercepted = await interceptsHere()
          const taken = await port({
            kind: 'call',
            intercepted,
            extension: String(id),
            name,
            ...plain,
          })
          return taken.isOk() ? ok(undefined) : taken
        }
        return call
      },
    })

  return {
    email: Object.defineProperty({ send } as SiteEmail, PORT, { value: port }),
    http: { post },
    extension,
  }
}
