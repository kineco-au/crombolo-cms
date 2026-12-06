/**
 * Running a form's handlers. `docs/forms.md`.
 *
 * The submission is already stored by the time anything here runs: these are
 * the side effects, and a side effect that fails must never cost the entry.
 * Each run is a queue row, claimed by one node and retried with a backoff, so
 * a mail server that is down for ten minutes delays an email rather than
 * losing it — and a multi-node site sends it once.
 *
 * Three types. The XSLT ones Umbraco has are gone (`docs/forms.md` says
 * why), and Slack is `sendToUrl` with a webhook URL rather than a type of its
 * own.
 */
import { type DocumentOperations, systemActor } from '@crombolo/content'
import {
  allFormFields,
  type FormValueToStore,
  formFieldType,
  type SchemaForm,
  type SchemaFormHandler,
  SITE_HANDLER_TYPE,
} from '@crombolo/core'
import {
  ContentTypeRepository,
  type Db,
  DocumentRepository,
  FormHandlerRepository,
  type FormHandlerRun,
  FormHandlerSecretRepository,
  type NodeSchemaState,
} from '@crombolo/data'
import type { EmailField, EmailProps, EmailRenderResult } from '@crombolo/render'
import { type EmailAttachment, type EmailPort, emailReady } from './email.ts'
import { htmlToText } from './email-text.ts'
import {
  type FormHandlerContext,
  formEntryOf,
  type HandlerRun,
  loadFormCode,
} from './form-site-code.ts'
import type { FormHandlerTypeDefinition } from './form-types.ts'
import { logger } from './logging.ts'
import type { MediaFileStore } from './media-files.ts'
import {
  checkedAddress,
  type OutboundOptions,
  OutboundRefused,
  pinnedFetch,
} from './outbound-address.ts'
import { openSecret, usableSecretKey } from './secrets.ts'

const log = logger('forms')

/** Attempts before a run is left for a person to look at. */
export const MAX_HANDLER_ATTEMPTS = 5
/** How long after each failed attempt to try again. */
const BACKOFF_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000]

export interface HandlerContext {
  form: SchemaForm
  values: readonly FormValueToStore[]
  entryId: string | null
  /** In place of a send-e-mail handler's `to`: a Library form's recipients (story 239). */
  recipients?: readonly string[]
  /** Which attempt this is, from 1. */
  attempt?: number
  /** When the run was queued; now when absent. */
  submittedAt?: Date
}

/** What an e-mail template is rendered from: its props, less the signal the renderer adds. */
export type EmailTemplateProps = Omit<EmailProps, 'signal'>

/** How long a bundle's handler may run before its signal aborts. */
const BUNDLE_HANDLER_TIMEOUT_MS = 60_000

export interface HandlerDeps {
  db: Db
  /** Absent when the site has no e-mail; a `sendEmail` handler then says so. */
  email?: EmailPort
  mediaFiles?: MediaFileStore
  fetch?: typeof fetch
  /** Where a send-to-URL handler may go (story 304); a test's own lookup. */
  outbound?: Omit<OutboundOptions, 'fetch'>
  /** Opens a send-to-URL handler's secret headers. */
  secretKey?: string
  nodeState?: NodeSchemaState
  nodeId?: string
  /** Told when a handler published something, so the cache is dropped. */
  onContentChanged?: () => void
  /**
   * Saves a submission as a page as the site (story 170), recorded and announced
   * as any page made in the backoffice is. Without them it writes directly.
   */
  operations?: DocumentOperations
  /** The handler types wired bundles add, by type. */
  bundleHandlers?: ReadonlyMap<string, FormHandlerTypeDefinition>
  /** `handlers/`, where the site's own handlers are (story 503). */
  handlersDir?: string
  /** Renders a `template` component to HTML; absent, a handler naming one cannot send. */
  renderEmail?: (alias: string, props: EmailTemplateProps) => Promise<EmailRenderResult>
  /** The site's name and address, for an e-mail template. */
  site?: () => Promise<{ name: string; url: string }>
  /** A form's words in the default language, so a message shows them and not their keys. */
  resolveForm?: (form: SchemaForm) => Promise<SchemaForm>
}

export type HandlerResult =
  | { ok: true; detail?: string }
  /** `retry` false means trying again cannot help until something changes. */
  | { ok: false; error: string; retry: boolean }

// ------------------------------------------------------------------ substitution

/** What a person reads for a value: the label a visitor chose, for a choice from a source. */
const shown = (value: FormValueToStore): string[] => value.labels ?? value.values

const firstValue = (values: readonly FormValueToStore[], alias: string): string => {
  const found = values.find((value) => value.fieldAlias.toLowerCase() === alias.toLowerCase())
  return found ? shown(found).join(', ') : ''
}

/**
 * `{fieldAlias}` in a handler setting becomes what was submitted for it.
 *
 * This is all that is left of Umbraco Forms' magic strings, and deliberately:
 * there the seven syntaxes exist because Razor cannot reach into the record. A
 * view here is TSX and reads the model directly, so the only place substitution
 * is needed is a handler's own settings.
 */
export function substitute(text: string, values: readonly FormValueToStore[]): string {
  return text.replace(/\{([A-Za-z][A-Za-z0-9]*)\}/g, (whole, alias: string) => {
    const found = values.find((value) => value.fieldAlias.toLowerCase() === alias.toLowerCase())
    // An unknown alias is left as it was written, so a stray brace in a subject
    // line reads as itself rather than vanishing.
    return found ? shown(found).join(', ') : whole
  })
}

const asString = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined

const asList = (value: unknown): string[] =>
  typeof value === 'string'
    ? value
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean)
    : []

/**
 * The submission as a reader sees it: caption, then what was entered. A field
 * in `leftOut` (lower-cased aliases) says it was left out rather than showing
 * its answer.
 */
export function plainSummary(
  context: HandlerContext,
  leftOut: ReadonlySet<string> = new Set(),
): string {
  const captions = new Map(
    allFormFields(context.form).map((field) => [field.alias, field.caption || field.alias]),
  )
  const lines = context.values.map(
    (value) =>
      `${captions.get(value.fieldAlias) ?? value.fieldAlias}: ${
        leftOut.has(value.fieldAlias.toLowerCase())
          ? '(sensitive, not included)'
          : value.values.length > 0
            ? shown(value).join(', ')
            : '(not answered)'
      }`,
  )
  return [`${context.form.name}`, '', ...lines].join('\n')
}

/**
 * The sensitive fields a handler leaves out, lower-cased: all of them unless it
 * sets `include-sensitive = true`.
 */
export function leftOutFields(form: SchemaForm, handler: SchemaFormHandler): Set<string> {
  if (handler.settings['include-sensitive'] === true) return new Set()
  return new Set(
    allFormFields(form)
      .filter((field) => field.sensitive)
      .map((field) => field.alias.toLowerCase()),
  )
}

/** The values with every left-out field emptied, so substitution shows nothing for it. */
const withoutLeftOut = (
  values: readonly FormValueToStore[],
  leftOut: ReadonlySet<string>,
): FormValueToStore[] =>
  values.map((value) =>
    leftOut.has(value.fieldAlias.toLowerCase())
      ? { fieldAlias: value.fieldAlias, values: [] }
      : value,
  )

/** An e-mail template's props: the form, its fields in order, and where it came from. */
export function emailTemplateProps(
  context: HandlerContext,
  leftOut: ReadonlySet<string>,
  subject: string,
  site: { name: string; url: string },
): EmailTemplateProps {
  const sent = withoutLeftOut(context.values, leftOut)
  const byAlias = new Map(sent.map((value) => [value.fieldAlias.toLowerCase(), value]))
  const fields: EmailField[] = allFormFields(context.form)
    // A heading or a paragraph collects nothing; a bundle's type is kept, since
    // only its own declaration could say it is presentational.
    .filter((field) => formFieldType(field.type)?.presentational !== true)
    .map((field) => {
      const found = byAlias.get(field.alias.toLowerCase())
      const values = found ? shown(found) : []
      return {
        alias: field.alias,
        caption: field.caption || field.alias,
        type: field.type,
        values,
        answered: values.length > 0,
        sensitive: field.sensitive,
        leftOut: leftOut.has(field.alias.toLowerCase()),
      }
    })
  return {
    form: context.form,
    fields,
    value: (alias) => {
      const found = byAlias.get(alias.toLowerCase())
      return found ? shown(found).join(', ') : ''
    },
    entry: { id: context.entryId, submittedAt: context.submittedAt ?? new Date() },
    site,
    subject,
  }
}

// ------------------------------------------------------------------ send email

async function sendEmail(
  handler: SchemaFormHandler,
  context: HandlerContext,
  deps: HandlerDeps,
): Promise<HandlerResult> {
  if (!emailReady(deps.email))
    return {
      ok: false,
      // Retrying cannot help: this is configuration, not weather.
      retry: false,
      error:
        'This site has no e-mail provider, so the handler cannot send. Configure CROMBOLO_EMAIL_PROVIDER, or `email` in crombolo.config.ts.',
    }

  const settings = handler.settings
  // Sensitive answers stay out of every part of the e-mail unless the handler
  // asks for them: an inbox is not covered by the sensitive-data permission.
  const leftOut = leftOutFields(context.form, handler)
  const values = withoutLeftOut(context.values, leftOut)
  const to =
    context.recipients && context.recipients.length > 0
      ? [...context.recipients]
      : asList(substitute(asString(settings.to) ?? '', values))
  if (to.length === 0) return { ok: false, retry: false, error: 'The handler has no recipient.' }
  const subject = substitute(asString(settings.subject) ?? context.form.name, values).trim()

  let html: string | undefined
  let text: string
  const template = asString(settings.template)
  if (template) {
    const rendered = await renderTemplate(template, context, leftOut, subject, deps)
    if (!rendered.ok) return rendered
    html = rendered.html
    text = htmlToText(html)
  } else
    text = settings.body
      ? substitute(String(settings.body), values)
      : plainSummary(context, leftOut)

  const attachments: EmailAttachment[] = []
  if (settings['attach-uploads'] === true && deps.mediaFiles) {
    const uploadAliases = new Set(
      allFormFields(context.form)
        .filter((field) => field.type === 'fileUpload')
        .map((field) => field.alias),
    )
    for (const value of values) {
      if (!uploadAliases.has(value.fieldAlias)) continue
      for (const src of value.values) {
        const file = await deps.mediaFiles.open(src)
        if (!file) continue
        attachments.push({
          filename: src.split('/').pop() ?? 'attachment',
          contentType: file.contentType,
          bytes: await file.bytes(),
        })
      }
    }
  }

  const result = await deps.email.send({
    to: to.map((email) => ({ email })),
    cc: asList(asString(settings.cc) ?? '').map((email) => ({ email })),
    bcc: asList(asString(settings.bcc) ?? '').map((email) => ({ email })),
    replyTo: (() => {
      const replyTo = asString(settings['reply-to'])
      const resolved = replyTo ? substitute(replyTo, values) : undefined
      return resolved ? { email: resolved } : undefined
    })(),
    from: (() => {
      const from = asString(settings.from)
      return from ? { email: from } : undefined
    })(),
    subject,
    text,
    ...(html === undefined ? {} : { html }),
    attachments: attachments.length > 0 ? attachments : undefined,
  })
  // A provider that refused is worth another go: a 500 or a timeout is weather.
  return result.ok ? { ok: true } : { ok: false, retry: true, error: result.error }
}

/**
 * The HTML of a handler's e-mail template, or why there is none.
 *
 * Both failures are retried. A template missing now may be one a node has not
 * caught up with after a deploy; one that throws may be reading something that
 * is briefly unavailable. After the last attempt the run is left failed, with
 * the reason a person can act on.
 */
async function renderTemplate(
  template: string,
  context: HandlerContext,
  leftOut: ReadonlySet<string>,
  subject: string,
  deps: HandlerDeps,
): Promise<{ ok: true; html: string } | (HandlerResult & { ok: false })> {
  if (!deps.renderEmail)
    return {
      ok: false,
      retry: false,
      error: `The e-mail template '${template}' cannot be rendered here: this server renders no templates.`,
    }
  try {
    const site = (await deps.site?.()) ?? { name: '', url: '' }
    const rendered = await deps.renderEmail(
      template,
      emailTemplateProps(context, leftOut, subject, site),
    )
    if (rendered.status === 'ok') return { ok: true, html: rendered.html }
    return {
      ok: false,
      retry: true,
      error:
        rendered.status === 'missing'
          ? `There is no e-mail template '${template}': no components/${template}.tsx in the views this node serves.`
          : rendered.message,
    }
  } catch (error) {
    return {
      ok: false,
      retry: true,
      error: `The e-mail template '${template}' failed: ${error instanceof Error ? error.message : String(error)}`,
    }
  }
}

// ------------------------------------------------------------------ save as content

async function saveAsContent(
  handler: SchemaFormHandler,
  context: HandlerContext,
  deps: HandlerDeps,
): Promise<HandlerResult> {
  const settings = handler.settings
  const alias = asString(settings['content-type'])
  if (!alias) return { ok: false, retry: false, error: 'The handler names no content type.' }

  const types = new ContentTypeRepository(deps.db)
  const type = await types.byAlias(alias)
  if (!type) return { ok: false, retry: false, error: `There is no content type '${alias}'.` }

  const parent = asString(settings.parent)
  const map = (
    settings.map && typeof settings.map === 'object' && !Array.isArray(settings.map)
      ? (settings.map as Record<string, unknown>)
      : {}
  ) as Record<string, string>

  const nameField = asString(settings['name-field'])
  const name =
    (nameField ? firstValue(context.values, nameField) : '') ||
    `${context.form.name} ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`

  const input = {
    key: crypto.randomUUID(),
    contentTypeKey: type.key,
    componentKey: null,
    // `root` or nothing both mean the top of the tree.
    parentKey: parent && parent !== 'root' ? parent : null,
    values: Object.entries(map).map(([fieldAlias, propertyAlias]) => ({
      alias: propertyAlias,
      culture: null,
      segment: null,
      value: firstValue(context.values, fieldAlias),
    })),
    variants: [{ culture: null, segment: null, name }],
  }
  if (deps.operations) {
    const actor = systemActor(`The form "${context.form.name}"`, {
      note: `from a submission to "${context.form.name}"`,
    })
    const result =
      settings.publish === true
        ? await deps.operations.createAndPublish(actor, input, null)
        : await deps.operations.create(actor, input)
    if (result.ok) return { ok: true, detail: result.key }
    // A node behind the schema, or a parent not yet published, resolves on its own: worth retrying.
    return {
      ok: false,
      retry: result.kind === 'conflict' || result.kind === 'blocked',
      error: result.reason,
    }
  }
  const documents = new DocumentRepository(deps.db, {
    nodeState: deps.nodeState,
    nodeId: deps.nodeId,
  })
  try {
    const created = await documents.create({
      key: crypto.randomUUID(),
      contentTypeKey: type.key,
      componentKey: null,
      // `root` or nothing both mean the top of the tree.
      parentKey: parent && parent !== 'root' ? parent : null,
      values: Object.entries(map).map(([fieldAlias, propertyAlias]) => ({
        alias: propertyAlias,
        culture: null,
        segment: null,
        value: firstValue(context.values, fieldAlias),
      })),
      variants: [{ culture: null, segment: null, name }],
    })
    if (settings.publish === true) {
      await documents.publish(created.key, null)
      deps.onContentChanged?.()
    }
    return { ok: true, detail: created.key }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    // A node behind the schema cannot write; that resolves on its own when the
    // deploy finishes, so it is worth retrying. Anything else is not.
    const retry = message.includes('may not write') || message.includes('not published')
    return { ok: false, retry, error: message }
  }
}

// ------------------------------------------------------------------ send to url

/** A header the form names as secret, its value kept sealed in the database (story 304). */
export const isSecretHeader = (value: unknown): value is { secret: true } =>
  Boolean(value && typeof value === 'object' && (value as { secret?: unknown }).secret === true)

/** What a log keeps of a refusal: a short text answer, nothing of any other. */
async function answerText(response: Response): Promise<string> {
  const type = response.headers.get('content-type') ?? ''
  if (!/^text\/|json|xml/i.test(type)) return ''
  return (await response.text().catch(() => '')).trim().slice(0, 300)
}

/** The headers to send: those written in the form, and its secrets, opened for this URL. */
async function sendHeaders(
  handler: SchemaFormHandler,
  context: HandlerContext,
  deps: HandlerDeps,
  url: string,
): Promise<{ headers: Record<string, string> } | { error: string }> {
  const settings = handler.settings.headers
  const written =
    settings && typeof settings === 'object' && !Array.isArray(settings)
      ? (settings as Record<string, unknown>)
      : {}
  const headers: Record<string, string> = {}
  const secret: string[] = []
  for (const [name, value] of Object.entries(written)) {
    if (isSecretHeader(value)) secret.push(name)
    else if (typeof value === 'string') headers[name] = value
  }
  if (secret.length === 0) return { headers }
  const key = usableSecretKey(deps.secretKey)
  const kept =
    context.form.key && handler.key
      ? await new FormHandlerSecretRepository(deps.db).of(context.form.key, handler.key)
      : new Map()
  for (const name of secret) {
    const stored = kept.get(name)
    if (!stored) return { error: `The secret header "${name}" has not been set.` }
    if (stored.url !== url)
      return {
        error: `The secret header "${name}" was set for another address; set it again for this one.`,
      }
    try {
      if (!key) throw new Error('no key')
      headers[name] = openSecret(stored.sealed, key)
    } catch {
      return {
        error: `The secret header "${name}" cannot be read with this server's CROMBOLO_SECRET_KEY; set it again.`,
      }
    }
  }
  return { headers }
}

/**
 * Why a form may not be saved sending where it says: a send-to-URL handler's
 * address, where its host already resolves, that the site does not send to. A
 * host that does not resolve yet is checked at each send instead.
 */
export async function refusedSendAddresses(
  form: SchemaForm,
  allowPrivateAddresses: boolean,
  lookup?: OutboundOptions['lookup'],
): Promise<{ path: string; message: string }[]> {
  const problems: { path: string; message: string }[] = []
  for (const [index, handler] of form.handlers.entries()) {
    const url = handler.type === 'sendToUrl' ? asString(handler.settings.url) : undefined
    if (!url || !URL.canParse(url)) continue
    try {
      await checkedAddress(new URL(url), { allowPrivateAddresses, lookup })
    } catch (error) {
      if (error instanceof OutboundRefused && !error.message.endsWith('has no address.'))
        problems.push({ path: `handler[${index}].settings.url`, message: error.message })
    }
  }
  return problems
}

async function sendToUrl(
  handler: SchemaFormHandler,
  context: HandlerContext,
  deps: HandlerDeps,
): Promise<HandlerResult> {
  const settings = handler.settings
  const url = asString(settings.url)
  if (!url) return { ok: false, retry: false, error: 'The handler names no URL.' }
  const method = settings.method === 'PUT' ? 'PUT' : 'POST'
  const headers = await sendHeaders(handler, context, deps, url)
  if ('error' in headers) return { ok: false, retry: false, error: headers.error }

  const fields: Record<string, string | string[]> = {}
  for (const value of context.values)
    fields[value.fieldAlias] =
      value.values.length === 1 ? (value.values[0] as string) : value.values

  const body: Record<string, unknown> = { fields }
  if (settings['include-standard-fields'] !== false) {
    body.form = context.form.alias
    body.formName = context.form.name
    body.entryId = context.entryId
    body.submittedAt = new Date().toISOString()
  }

  try {
    const response = await pinnedFetch(
      url,
      {
        method,
        headers: { 'content-type': 'application/json', ...headers.headers },
        body: JSON.stringify(body),
      },
      { ...deps.outbound, fetch: deps.fetch },
    )
    if (response.ok) return { ok: true, detail: String(response.status) }
    // Story 304: a redirect is the receiver's answer, never followed.
    if (response.status >= 300 && response.status < 400)
      return {
        ok: false,
        retry: false,
        error: `the endpoint answered ${response.status}, a redirect, which is not followed`,
      }
    const detail = await answerText(response)
    // A 4xx will not fix itself; a 5xx might.
    return {
      ok: false,
      retry: response.status >= 500,
      error: `the endpoint answered ${response.status}${detail ? `: ${detail}` : ''}`,
    }
  } catch (error) {
    return {
      ok: false,
      retry: !(error instanceof OutboundRefused),
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

// ------------------------------------------------------------------ the runner

export async function runHandler(
  handler: SchemaFormHandler,
  context: HandlerContext,
  deps: HandlerDeps,
): Promise<HandlerResult> {
  switch (handler.type) {
    case 'sendEmail':
      return sendEmail(handler, context, deps)
    case 'saveAsContent':
      return saveAsContent(handler, context, deps)
    case 'sendToUrl':
      return sendToUrl(handler, context, deps)
    case SITE_HANDLER_TYPE:
      return runSiteHandler(handler, context, deps)
  }
  const bundled = deps.bundleHandlers?.get(handler.type)
  if (!bundled)
    return {
      ok: false,
      retry: false,
      error: `No wired bundle provides the handler type "${handler.type}".`,
    }
  return runBundleHandler(bundled, handler, context, deps)
}

/** What a bundle's handler and a site's are given: narrow capabilities rather than the deps. */
function handlerCapabilities(
  handler: SchemaFormHandler,
  context: HandlerContext,
  deps: HandlerDeps,
): FormHandlerContext {
  const named = logger('forms', handler.run ? handler.name : handler.type)
  const signal = AbortSignal.timeout(BUNDLE_HANDLER_TIMEOUT_MS)
  return {
    form: {
      key: context.form.key ?? context.form.alias,
      alias: context.form.alias,
      name: context.form.name,
    },
    entryId: context.entryId,
    attempt: context.attempt ?? 1,
    fetch: (input, init) => (deps.fetch ?? fetch)(input, { signal, ...init }),
    sendEmail: async (message) =>
      emailReady(deps.email)
        ? deps.email.send(message)
        : { ok: false, error: 'This site has no e-mail set up.' },
    log: {
      info: (message, properties) => named.info(message, properties),
      warn: (message, properties) => named.warn(message, properties),
      error: (message, properties) => named.error(message, properties),
    },
    signal,
  }
}

/** A bundle's handler, given the submission and narrow capabilities rather than the deps. */
async function runBundleHandler(
  definition: FormHandlerTypeDefinition,
  handler: SchemaFormHandler,
  context: HandlerContext,
  deps: HandlerDeps,
): Promise<HandlerResult> {
  const values: Record<string, readonly string[]> = {}
  const labels: Record<string, readonly string[]> = {}
  for (const value of context.values) {
    values[value.fieldAlias] = value.values
    if (value.labels) labels[value.fieldAlias] = value.labels
  }
  return definition.run({
    ...handlerCapabilities(handler, context, deps),
    values,
    labels,
    settings: handler.settings,
  })
}

/** The site's own handler (story 503), given its entry typed by the form's fields. */
async function runSiteHandler(
  handler: SchemaFormHandler,
  context: HandlerContext,
  deps: HandlerDeps,
): Promise<HandlerResult> {
  if (!deps.handlersDir || !handler.run)
    return { ok: false, retry: false, error: 'This site has no handlers/ folder to run it from.' }
  let run: HandlerRun
  try {
    run = await loadFormCode(deps.handlersDir, handler.run, 'formHandler')
  } catch (error) {
    return { ok: false, retry: false, error: (error as Error).message }
  }
  const answer = await run(
    formEntryOf(context.form, context.values, context.entryId),
    handlerCapabilities(handler, context, deps),
  )
  return answer ?? { ok: true }
}

export interface RunReport {
  claimed: number
  done: number
  retrying: number
  failed: number
}

export interface HandlerRunner {
  /** Runs what is due. Called by the job timer, and directly by tests. */
  runDue(now?: Date, limit?: number): Promise<RunReport>
}

/** When to try again after this many attempts, or undefined to give up. */
export function retryAfter(attempts: number, now: Date): Date | undefined {
  if (attempts >= MAX_HANDLER_ATTEMPTS) return undefined
  const delay = BACKOFF_MS[Math.min(attempts - 1, BACKOFF_MS.length - 1)] ?? 60_000
  return new Date(now.getTime() + delay)
}

export function createHandlerRunner(
  deps: HandlerDeps & { forms: { byKey(key: string): SchemaForm | undefined } },
): HandlerRunner {
  const runs = new FormHandlerRepository(deps.db)

  const execute = async (run: FormHandlerRun, now: Date): Promise<keyof RunReport> => {
    const form = deps.forms.byKey(run.formKey)
    if (!form) {
      // The definition is a file, and it is gone. There is nothing to run and
      // nothing to retry, so the row records why rather than sitting pending.
      await runs.fail(run.id, `The form '${run.formAlias}' is no longer in components/forms/.`)
      return 'failed'
    }
    const handler = form.handlers.find(
      (candidate) => candidate.name.toLowerCase() === run.handlerName.toLowerCase(),
    )
    if (!handler) {
      await runs.fail(run.id, `'${run.handlerName}' is no longer a handler on this form.`)
      return 'failed'
    }

    const context: HandlerContext = {
      form: (await deps.resolveForm?.(form)) ?? form,
      values: run.payload,
      entryId: run.entryId,
      ...(run.recipients ? { recipients: run.recipients } : {}),
      attempt: run.attempts,
      submittedAt: run.createDate,
    }
    let result: HandlerResult
    try {
      result = await runHandler(handler, context, deps)
    } catch (error) {
      // A handler that throws is a bug, not a refusal; it is still retried,
      // because the usual cause is something transient underneath it.
      result = {
        ok: false,
        retry: true,
        error: error instanceof Error ? (error.stack ?? error.message) : String(error),
      }
    }

    if (result.ok) {
      await runs.succeed(run.id)
      return 'done'
    }
    const again = result.retry ? retryAfter(run.attempts, now) : undefined
    await runs.fail(run.id, result.error, again)
    if (again) {
      log.warning("'{handler}' on {form} failed and will be retried: {detail}", {
        handler: run.handlerName,
        form: run.formAlias,
        detail: result.error,
      })
      return 'retrying'
    }
    log.error("'{handler}' on {form} failed: {detail}", {
      handler: run.handlerName,
      form: run.formAlias,
      detail: result.error,
    })
    return 'failed'
  }

  return {
    async runDue(now = new Date(), limit = 25) {
      const report: RunReport = { claimed: 0, done: 0, retrying: 0, failed: 0 }
      for (const due of await runs.due(now, limit)) {
        // Another node may have taken it between the read and here, which is
        // exactly what the claim is for.
        const claimed = await runs.claim(due.id)
        if (!claimed) continue
        report.claimed++
        report[await execute(claimed, now)]++
      }
      return report
    },
  }
}
