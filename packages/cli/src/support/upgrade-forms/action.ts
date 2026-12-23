/**
 * What a form's file did once it was sent or approved, as its action's code (story 751): its
 * validator, its handlers and where it sent the visitor. `docs/packaging-and-upgrades.md`.
 */
import { posix } from 'node:path'
import {
  allFormFields,
  isBuiltInHandlerType,
  isValidEmail,
  type SchemaForm,
  type SchemaFormField,
  type SchemaFormHandler,
  SITE_HANDLER_TYPE,
} from '@crombolo/core'
import { FormLeft } from './left.ts'
import { answered, extensionsHandler } from './type.ts'
import { quoted, template } from './words.ts'

/** A handler's or validator's function in the site's code. */
export interface SiteFunction {
  /** What its module exports it as. */
  name: string
  /** Its module, by its path from the site's folder. */
  file: string
  /** Whether its module is under `components/`, where an action reaches it. */
  inside: boolean
  /** Its job, `forms.tellCrm`. */
  job: string
  /** Its code, for what it asks of what it is given. */
  source: string
}

export interface ActionAsked {
  form: SchemaForm
  /** Its type's alias and its file, by its path from `components/`. */
  type: { alias: string; file: string }
  /** The address of the page it sends the visitor to. */
  goTo?: string
  /** Whether a page hands it an editor's words, a page to go to among them. */
  handed: boolean
  /** Whether an editor's addresses are e-mailed once an entry is approved, which has none to hand. */
  handedOnApproval: boolean
  siteFunction(run: string): SiteFunction
}

export interface ActionMade {
  /** Its module, by its path from `components/`. */
  file: string
  text: string
  /** What the form is sent to; undefined where it only has something to do on approval. */
  name?: string
  /** The functions it queues as jobs. */
  jobs: SiteFunction[]
  /** What an operator should know of it. */
  notes: string[]
}

/** What a handler's and a validator's function are given by. */
export const HANDLER_MODULE = 'form-handler.ts'

type Part = { text: string } | { field: SchemaFormField }

const WIDTH = 100
const indent = (lines: readonly string[], by = 2) =>
  lines.map((line) => (line ? `${' '.repeat(by)}${line}` : line))

/** An object or a call's arguments, on one line where it fits. */
function object(entries: readonly string[], before: number): string[] {
  const flat = `{ ${entries.join(', ')} }`
  if (before + flat.length <= WIDTH && !flat.includes('\n')) return [flat]
  return ['{', ...indent(entries.flatMap((entry) => `${entry},`.split('\n'))), '}']
}

const called = (opening: string, argument: readonly string[], closing: string): string[] =>
  argument.length === 1
    ? [`${opening}${argument[0]}${closing}`]
    : [`${opening}${argument[0]}`, ...argument.slice(1, -1), `${argument.at(-1)}${closing}`]

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined

class ActionWriter {
  readonly #form: SchemaForm
  readonly #fields: readonly SchemaFormField[]
  readonly #conditional: ReadonlySet<string>
  readonly jobs = new Map<string, SiteFunction>()
  readonly direct = new Map<string, SiteFunction>()
  readonly notes = new Set<string>()
  /** Whether it reads the addresses an editor wrote. */
  addresses = false

  constructor(
    private readonly asked: ActionAsked,
    /** The entry's answers, and its uploads' addresses, in the code. */
    private readonly at: { values: string; kept: string; id: string },
    private readonly on: 'submit' | 'approve',
  ) {
    this.#form = asked.form
    this.#fields = answered(asked.form)
    this.#conditional = new Set(
      asked.form.pages.flatMap((page) =>
        page.groups.flatMap((group) =>
          group.fields
            .filter((field) => page.condition || group.condition || field.condition)
            .map(({ alias }) => alias),
        ),
      ),
    )
  }

  /** `text` with the answers it names, those left out taken away. */
  #parts(source: string, leftOut: boolean): Part[] {
    const out: Part[] = []
    let from = 0
    for (const match of source.matchAll(/\{([A-Za-z][A-Za-z0-9]*)\}/g)) {
      const alias = (match[1] as string).toLowerCase()
      const field = this.#fields.find((one) => one.alias.toLowerCase() === alias)
      if (!field) continue
      if (match.index > from) out.push({ text: source.slice(from, match.index) })
      from = match.index + match[0].length
      if (field.sensitive && leftOut) continue
      out.push({ field })
    }
    if (from < source.length) out.push({ text: source.slice(from) })
    return out
  }

  #certain(field: SchemaFormField): boolean {
    if (this.#conditional.has(field.alias)) return false
    return field.mandatory || ['checkbox', 'dataConsent', 'multipleChoice'].includes(field.type)
  }

  /** An answer as text, as an entry shows it. */
  #shown(field: SchemaFormField, inTemplate = false): string {
    if (field.source)
      throw new FormLeft(
        `it writes the choice made in "${field.alias}", which comes from ${field.source.kind === 'content' ? 'the pages beneath one' : 'the dictionary'}, by the name a visitor saw, and an action has its key`,
        `the action, with \`{ entry }\` for the e-mail's own list, which has the name`,
      )
    const upload = field.type === 'fileUpload'
    const value = `${upload ? this.at.kept : this.at.values}.${field.alias}`
    const certain = this.#certain(field)
    if (field.type === 'multipleChoice' || (upload && field.multiple))
      return `${certain ? value : `(${value} ?? [])`}.join(', ')`
    const textual = !['number', 'checkbox', 'dataConsent'].includes(field.type)
    const answer = certain ? value : `${value} ?? ''`
    return textual || inTemplate ? answer : `String(${answer})`
  }

  /** The text as code, with a fallback where it may come to nothing. */
  #code(parts: readonly Part[], otherwise?: string): string {
    const [only] = parts
    const said = parts.some((part) => 'text' in part && part.text.trim() !== '')
    const sure = said || parts.some((part) => 'field' in part && this.#certain(part.field))
    const fallback = sure || otherwise === undefined ? '' : ` || ${quoted(otherwise)}`
    if (parts.length === 0) return quoted(otherwise ?? '')
    if (parts.length === 1 && only) {
      if ('text' in only) return quoted(only.text)
      const shown = this.#shown(only.field)
      return fallback && shown.includes('??') ? `(${shown})${fallback}` : `${shown}${fallback}`
    }
    return `${template(
      parts.map((part) => ('text' in part ? part : { code: this.#shown(part.field, true) })),
    )}${fallback}`
  }

  /** A literal list of addresses. */
  #addresses(handler: SchemaFormHandler, setting: string): string | undefined {
    const list = (text(handler.settings[setting]) ?? '')
      .split(',')
      .map((one) => one.trim())
      .filter(Boolean)
    for (const address of list) this.#address(handler, setting, address)
    return list.length === 0
      ? undefined
      : list.length === 1
        ? quoted(list[0] as string)
        : `[${list.map(quoted).join(', ')}]`
  }

  #address(handler: SchemaFormHandler, setting: string, address: string) {
    if (!isValidEmail(address))
      throw new FormLeft(
        `its e-mail "${handler.name}" has \`${setting}\` "${address}", which is more than an address`,
        'the address alone in `site().email.send`, in the form’s action',
      )
  }

  #to(handler: SchemaFormHandler, leftOut: boolean): string {
    const groups: Part[][] = [[]]
    for (const part of this.#parts(text(handler.settings.to) ?? '', leftOut)) {
      if ('field' in part) {
        groups.at(-1)?.push(part)
        continue
      }
      const [first = '', ...rest] = part.text.split(',')
      groups.at(-1)?.push({ text: first })
      for (const one of rest) groups.push([{ text: one }])
    }
    let optional = false
    const each = groups
      .map((group) => {
        const trimmed = group.filter((part) => 'field' in part || part.text !== '')
        const [only] = trimmed
        if (trimmed.length === 1 && only && 'text' in only) return only.text.trim()
        return trimmed.filter((part) => 'field' in part || part.text.trim() !== '')
      })
      .filter((one) => one.length > 0)
      .map((one) => {
        if (typeof one === 'string') {
          this.#address(handler, 'to', one)
          return quoted(one)
        }
        const [only] = one
        if (one.length === 1 && only && 'field' in only) {
          const shown = this.#shown(only.field)
          const whole = shown.replace(/ \?\? ''$/, '')
          if (whole !== shown) optional = true
          return whole
        }
        return this.#code(one)
      })
    if (each.length === 0)
      throw new FormLeft(
        `its e-mail "${handler.name}" goes to nobody, as the address it names is a sensitive answer`,
        'the action, with `includeSensitive: true` if it should be sent there',
      )
    if (each.length === 1) return optional ? `${each[0]} ?? []` : (each[0] as string)
    return `[${each.join(', ')}]${optional ? '.filter((one) => one !== undefined)' : ''}`
  }

  email(handler: SchemaFormHandler): string[] {
    const { settings } = handler
    const sensitive = settings['include-sensitive'] === true
    const leftOut = !sensitive
    let to = this.#to(handler, leftOut)
    if (this.asked.handed && this.on === 'submit') {
      this.addresses = true
      to = `recipients.length > 0 ? recipients : ${/ \?\? /.test(to) ? `(${to})` : to}`
    } else if (this.asked.handedOnApproval && this.on === 'approve')
      throw new FormLeft(
        `its e-mail "${handler.name}" goes on approval to the addresses written on a Library form, which an entry does not keep`,
        'the action, `onApproved` with the addresses in its code',
      )
    const body = typeof settings.body === 'string' && settings.body ? settings.body : undefined
    const design = text(settings.template)
    const attach = settings['attach-uploads'] === true
    const reply = text(settings['reply-to'])
    const replies = reply ? this.#parts(reply, leftOut) : []
    const [answer] = replies
    const replyTo =
      replies.length === 0
        ? undefined
        : replies.length === 1 && answer && 'field' in answer
          ? this.#shown(answer.field).replace(/ \?\? ''$/, '')
          : this.#code(replies)
    if (reply && !/\{/.test(reply)) this.#address(handler, 'replyTo', reply)
    const cc = this.#addresses(handler, 'cc')
    const bcc = this.#addresses(handler, 'bcc')
    const from = this.#addresses(handler, 'from')
    const subject = this.#code(
      this.#parts(text(settings.subject) ?? this.#form.name, leftOut),
      this.#form.name,
    )
    const listed = design !== undefined || body === undefined || attach
    return called(
      'site().email.send(',
      object(
        [
          `to: ${to}`,
          ...(cc ? [`cc: ${cc}`] : []),
          ...(bcc ? [`bcc: ${bcc}`] : []),
          ...(replyTo ? [`replyTo: ${replyTo}`] : []),
          ...(from ? [`from: ${from}`] : []),
          `subject: ${subject}`,
          ...(design ? [`template: ${quoted(design)}`] : []),
          ...(body !== undefined && !design
            ? [`body: ${this.#code(this.#parts(body, leftOut), this.#form.name)}`]
            : []),
          ...(listed ? ['entry'] : []),
          ...(attach ? ['attachUploads: true'] : []),
          ...(sensitive && listed ? ['includeSensitive: true'] : []),
        ],
        30,
      ),
      ')',
    )
  }

  url(handler: SchemaFormHandler): string[] {
    const { settings } = handler
    if (settings.method === 'PUT')
      throw new FormLeft(
        `its handler "${handler.name}" sends with PUT, and \`site().http.post\` posts`,
        'a `fetch` of your own in the form’s action, or in a job it queues',
      )
    if (settings['include-standard-fields'] === false)
      throw new FormLeft(
        `its handler "${handler.name}" sends the answers without the form's name and the entry's id, which \`site().http.post\` sends with an entry`,
        '`site().http.post(url, { fields: { … } })` with the answers it sends, in the form’s action',
      )
    const headers = Object.entries((settings.headers ?? {}) as Record<string, unknown>)
    const secret = headers.filter(([, value]) => typeof value !== 'string').map(([name]) => name)
    if (secret.length > 0)
      throw new FormLeft(
        `its handler "${handler.name}" sends the secret header${secret.length > 1 ? 's' : ''} ${secret.join(', ')}, whose value is sealed in the database`,
        `\`site().http.post\` in the form's action, with ${secret.map((name) => `\`${name}\``).join(' and ')} read from the environment, as \`process.env.…\``,
      )
    const options = [
      ...(headers.length > 0
        ? [
            `headers: { ${headers.map(([name, value]) => `${/^[A-Za-z_$][\w$]*$/.test(name) ? name : quoted(name)}: ${quoted(value as string)}`).join(', ')} }`,
          ]
        : []),
      ...(this.#fields.some((field) => field.sensitive) ? ['includeSensitive: true'] : []),
    ]
    const opening = `site().http.post(${quoted(text(settings.url) ?? '')}, entry`
    return options.length === 0
      ? [`${opening})`]
      : called(`${opening}, `, object(options, opening.length + 10), ')')
  }

  content(handler: SchemaFormHandler): { create: string[]; publish: boolean } {
    const { settings } = handler
    const answer = (alias: string) => {
      const field = this.#fields.find((one) => one.alias.toLowerCase() === alias.toLowerCase())
      return field ? this.#shown(field) : "''"
    }
    const named = text(settings['name-field'])
    const dated = template([
      { text: `${this.#form.name} ` },
      { code: "new Date().toISOString().slice(0, 16).replace('T', ' ')" },
    ])
    const by = named && answer(named)
    const field = this.#fields.find((one) => one.alias.toLowerCase() === named?.toLowerCase())
    const name = !by
      ? dated
      : field && this.#certain(field)
        ? by
        : `${by.replace(/ \?\? ''$/, '')} || ${dated}`
    const parent = text(settings.parent)
    const values = Object.entries((settings.map ?? {}) as Record<string, string>).map(
      ([from, property]) => {
        const value = answer(from)
        return value === property ? property : `${property}: ${value}`
      },
    )
    this.notes.add(
      'saves pages as the API user `content.actAs` names in crombolo.config.ts, which has to be allowed to',
    )
    return {
      create: called(
        'site().content.create(',
        object(
          [
            `parent: ${parent && parent !== 'root' ? quoted(parent) : 'null'}`,
            `contentType: ${quoted(text(settings['content-type']) ?? '')}`,
            `name: ${name}`,
            ...(values.length > 0 ? [`values: ${object(values, 14).join('\n')}`] : []),
          ],
          40,
        ),
        ')',
      ),
      publish: settings.publish === true,
    }
  }

  /** What a function of the site's is given of the entry. */
  handed(run: SiteFunction, values: string, id: string): string[] {
    const uploads = this.#fields.filter((field) => field.type === 'fileUpload' && !field.multiple)
    if (this.#fields.some((field) => field.source) && /\blabels\b/.test(run.source))
      throw new FormLeft(
        `\`${run.name}\` reads the names of the choices made, and an action has their keys`,
        `\`${run.name}\`, with the names found from their keys`,
      )
    const { key, alias, name } = this.#form
    // One typed by another form takes this one's answers as they come.
    const typed = new RegExp(
      `\\b${run.name}\\b[^=]*=\\s*form(?:Handler|Validator)\\s*<\\s*typeof ${alias}\\s*>`,
    ).test(run.source)
    const given = object(
      [
        `form: { key: ${quoted(key ?? alias)}, alias: ${quoted(alias)}, name: ${quoted(name)} }`,
        `entryId: ${id}`,
        uploads.length === 0
          ? `values: ${values}`
          : `values: { ...${values}, ${uploads.map((field) => `${field.alias}: [${values}.${field.alias}].filter((one) => one !== undefined)`).join(', ')} }`,
        'labels: {}',
      ],
      30,
    )
    return typed ? given : [...given.slice(0, -1), `${given.at(-1)} as never`]
  }
}

/** Refuses a handler no action's code stands for. */
function known(handler: SchemaFormHandler) {
  if (handler.type !== SITE_HANDLER_TYPE && !isBuiltInHandlerType(handler.type))
    throw extensionsHandler(handler.name, handler.type)
}

const awaited = (lines: readonly string[], before = 'await ') => [
  `${before}${lines[0]}`,
  ...lines.slice(1),
]

/** The form's action, or undefined where its entries are kept and nothing else is done. */
export function actionOf(asked: ActionAsked): ActionMade | undefined {
  const { form, type } = asked
  for (const handler of form.handlers) known(handler)
  const submitted = form.handlers.filter(({ on }) => on === 'submit')
  const approved = form.handlers.filter(({ on }) => on === 'approve')
  const goesOn = asked.goTo !== undefined || asked.handed
  const uploads = allFormFields(form).some((field) => field.type === 'fileUpload')
  if (!form.storeEntries && uploads && submitted.length > 0)
    throw new FormLeft(
      'it keeps no entries and sends the address of an uploaded file, which is kept only with an entry',
      'the action, with `entry.accept()` so that the file is kept, or `attachUploads: true` so that it is sent',
    )
  const sends = submitted.length > 0 || form.validator !== undefined || !form.storeEntries || goesOn
  if (!sends && approved.length === 0) return undefined

  const at = posix.join('actions/forms', `${form.alias}.ts`)
  const jobs = new Map<string, SiteFunction>()
  const notes = new Set<string>()
  const values = new Set<string>()
  const functions = new Map<string, SiteFunction>()
  const parts: string[] = []
  let addresses = false
  let handing = false

  if (sends) {
    const writer = new ActionWriter(
      asked,
      form.storeEntries
        ? { values: 'entry.values', kept: 'kept.value.values', id: 'kept.value.key' }
        : { values: 'entry.values', kept: 'entry.values', id: 'null' },
      'submit',
    )
    const body: string[] = []
    if (form.validator) {
      const check = asked.siteFunction(form.validator)
      if (!check.inside)
        throw new FormLeft(
          `its validator \`${check.name}\` reaches code outside components/, which an action cannot`,
          `\`${check.name}\` in a module under components/, called from the form's action`,
        )
      functions.set(check.name, check)
      body.push(
        ...awaited(
          called(`${check.name}(`, writer.handed(check, 'entry.values', 'null'), ')'),
          'const wrong = await ',
        ),
        'if (wrong) return entry.refuse(wrong)',
      )
    }
    const accepts = form.storeEntries && submitted.length > 0
    if (accepts) body.push('const kept = await entry.accept()', 'if (!kept.isOk()) return kept', '')
    for (const handler of submitted) {
      if (handler.type === 'sendEmail') body.push(...awaited(writer.email(handler)))
      else if (handler.type === 'sendToUrl') body.push(...awaited(writer.url(handler)))
      else if (handler.type === 'saveAsContent') {
        const { create, publish } = writer.content(handler)
        if (!publish) body.push(...awaited(create))
        else
          body.push(
            ...awaited(create, 'const made = await '),
            'if (made.isOk()) await site().content.publish(made.value.key)',
          )
      } else {
        const run = asked.siteFunction(handler.run ?? '')
        jobs.set(run.job, run)
        body.push(
          ...awaited(
            called(
              `site().jobs.enqueue(${quoted(run.job)}, `,
              writer.handed(
                run,
                form.storeEntries ? 'kept.value.values' : 'entry.values',
                form.storeEntries ? 'kept.value.key' : 'null',
              ),
              ')',
            ),
          ),
        )
      }
    }
    const saves = submitted.filter(
      ({ type, settings }) => type === 'saveAsContent' && settings.publish,
    )
    if (saves.length > 1) renumber(body)
    if (accepts) body.push('')
    const target = asked.handed
      ? asked.goTo !== undefined
        ? `String(entry.given.goTo || ${quoted(asked.goTo)})`
        : 'entry.given.goTo'
      : asked.goTo !== undefined
        ? quoted(asked.goTo)
        : undefined
    const plain = !form.storeEntries ? 'ok(undefined)' : accepts ? 'kept' : 'entry.accept()'
    if (!form.storeEntries) values.add('ok')
    if (target === undefined) body.push(`return ${plain}`)
    else {
      const onward = (to: string) => {
        if (form.storeEntries) return `entry.accept({ redirectTo: ${to} })`
        values.add('Outcome')
        return `Outcome.seeOther(${to})`
      }
      if (target === 'entry.given.goTo')
        body.push(
          'const { goTo } = entry.given',
          `return goTo ? ${onward('String(goTo)')} : ${plain}`,
        )
      else body.push(`return ${onward(target)}`)
    }
    addresses ||= writer.addresses
    if (writer.addresses)
      body.splice(
        body.findIndex((line) => line.startsWith('await site().email.send(')),
        0,
        'const recipients = addressesIn(entry.given.recipients)',
      )
    for (const note of writer.notes) notes.add(note)
    values.add('formAction')
    const uses = submitted.length > 0 && body.some((line) => line.includes('site()'))
    parts.push(
      [
        `export const send = formAction(${type.alias}, async (entry${uses ? ', { site }' : ''}) => {`,
        ...indent(body),
        '})',
      ].join('\n'),
    )
  }

  if (approved.length > 0) {
    const writer = new ActionWriter(
      asked,
      { values: 'entry.values', kept: 'entry.values', id: 'entry.key' },
      'approve',
    )
    values.add('onApproved')
    const alone = approved.length === 1
    const creates = approved.filter(({ type }) => type === 'saveAsContent')
    if (creates.length > 0 && !alone)
      notes.add(
        'on approval, a page that cannot be saved is written to the log alone, so that it holds back nothing else',
      )
    const body: string[] = []
    let given = 'site'
    for (const handler of approved) {
      if (handler.type === 'sendEmail')
        body.push(...awaited(writer.email(handler), alone ? 'return ' : 'await '))
      else if (handler.type === 'sendToUrl')
        body.push(...awaited(writer.url(handler), alone ? 'return ' : 'await '))
      else if (handler.type === 'saveAsContent') {
        const { create, publish } = writer.content(handler)
        body.push(...awaited(create, 'const made = await '))
        if (alone)
          body.push(
            publish
              ? 'return made.isOk() ? site().content.publish(made.value.key) : made'
              : 'return made',
          )
        else {
          body.push(
            `if (!made.isOk()) console.error(${quoted(`${form.name}: "${handler.name}" could not save a page.`)})`,
          )
          if (publish) body.push('else await site().content.publish(made.value.key)')
        }
      } else {
        const run = asked.siteFunction(handler.run ?? '')
        const entry = writer.handed(run, 'entry.values', 'entry.key')
        if (alone && run.inside) {
          functions.set(run.name, run)
          handing = true
          given = 'site, job, signal'
          body.push(
            `const told = await ${run.name}(`,
            ...indent([
              ...entry.slice(0, -1),
              `${entry.at(-1)},`,
              'handlerContext(site(), job.attempt, signal),',
            ]),
            ')',
            'if (told && !told.ok) throw new Error(told.error)',
          )
        } else {
          jobs.set(run.job, run)
          body.push(...awaited(called(`site().jobs.enqueue(${quoted(run.job)}, `, entry, ')')))
        }
      }
    }
    if (creates.length > 1) renumber(body)
    for (const note of writer.notes) notes.add(note)
    parts.push(
      [
        `export const approved = onApproved(${type.alias}, async (entry, { ${given} }) => {`,
        ...indent(body),
        '})',
      ].join('\n'),
    )
  }

  const here = posix.dirname(at)
  const specifier = (file: string) => {
    const path = posix.relative(here, file)
    return path.startsWith('.') ? path : `./${path}`
  }
  const imports = new Map<string, Set<string>>([[specifier(type.file), new Set([type.alias])]])
  const importing = (file: string, name: string) => {
    const from = specifier(file)
    imports.set(from, (imports.get(from) ?? new Set()).add(name))
  }
  for (const run of functions.values()) importing(run.file.replace(/^components\//, ''), run.name)
  if (handing) importing(`lib/handlers/${HANDLER_MODULE}`, 'handlerContext')
  const lines = [...imports]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([from, names]) => `import { ${[...names].sort(byName).join(', ')} } from ${quoted(from)}`)
  const out = [
    [
      `import { ${[...values].sort(byName).join(', ')} } from '@crombolo/crombolo/server'`,
      ...lines,
    ].join('\n'),
    ...parts,
    ...(addresses
      ? [
          `/** The addresses an editor wrote, separated by commas, semicolons or lines. */
const addressesIn = (written: unknown) =>
  String(written ?? '')
    .split(/[,;\\n]/)
    .map((address) => address.trim())
    .filter(Boolean)`,
        ]
      : []),
  ]
  return {
    file: at,
    text: `${out.join('\n\n')}\n`,
    ...(sends ? { name: 'send' } : {}),
    jobs: [...jobs.values()],
    notes: [...notes],
  }
}

const byName = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' })

/** Gives each page saved in one function a name of its own. */
function renumber(body: string[]) {
  let at = 0
  for (const [n, line] of body.entries()) {
    if (line.includes('const made = await')) at++
    body[n] = line.replace(/\bmade\b/g, at > 1 ? `made${at}` : 'made')
  }
}
