/**
 * The forms designer's handler operations: adding, retyping and removing a
 * form's handlers, and what each built-in type asks for. Pure, so each is
 * tested on its own (tests/forms-designer-handlers.test.ts).
 *
 * Every operation returns a new form. A setting the designer draws no field for
 * (`cc`, `body`, `map` and the rest) is kept as the file has it.
 */

/**
 * The settings the designer offers for the built-in types, in the shape a
 * bundle's type declares them. `design` is the e-mail design picker.
 */
export const BUILT_IN_HANDLER_SETTINGS = {
  sendEmail: [
    {
      key: 'to',
      label: 'Send to',
      kind: 'text',
      required: true,
      description:
        'One or more addresses, separated by commas. An alias in braces, such as {email}, puts in that answer.',
    },
    { key: 'subject', label: 'Subject', kind: 'text', required: true },
    { key: 'reply-to', label: 'Reply to', kind: 'text' },
    {
      key: 'template',
      label: 'E-mail design',
      kind: 'design',
      description: 'Standard lists each question with its answer.',
    },
    { key: 'attach-uploads', label: 'Attach uploaded files', kind: 'boolean' },
    {
      key: 'include-sensitive',
      label: 'Include sensitive answers',
      kind: 'boolean',
      description: 'Left off, answers to fields marked sensitive are not sent.',
    },
  ],
  saveAsContent: [
    { key: 'content-type', label: 'Document type alias', kind: 'text', required: true },
    {
      key: 'parent',
      label: 'Create under',
      kind: 'text',
      required: true,
      description: "The parent page's key, or root for the top of the tree.",
    },
    { key: 'name-field', label: 'Name it from the field', kind: 'text' },
    { key: 'publish', label: 'Publish straight away', kind: 'boolean' },
  ],
  sendToUrl: [
    { key: 'url', label: 'Address', kind: 'text', required: true },
    {
      key: 'include-standard-fields',
      label: "Include the form's name and when it was sent",
      kind: 'boolean',
      defaultValue: true,
    },
  ],
}

/**
 * What a switch writes: nothing when it matches the default, so a flag that is
 * off by default is absent rather than `false`, and one on by default the reverse.
 */
export const switchValue = (setting, checked) =>
  checked === (setting.defaultValue === true) ? undefined : checked

/** The fields to draw for a handler type: the built-in table, or what a bundle declares. */
export const handlerSettings = (type, info) =>
  BUILT_IN_HANDLER_SETTINGS[type] ?? info?.settings ?? []

/** A name no other handler on the form has, from the type's label. */
export function uniqueHandlerName(form, label) {
  const taken = new Set((form.handlers ?? []).map((handler) => handler.name.toLowerCase()))
  if (!taken.has(label.toLowerCase())) return label
  for (let n = 2; ; n++) if (!taken.has(`${label} ${n}`.toLowerCase())) return `${label} ${n}`
}

export function addHandler(form, type, label) {
  const handler = {
    key: crypto.randomUUID(),
    type,
    name: uniqueHandlerName(form, label),
    on: 'submit',
    settings: {},
  }
  return { ...form, handlers: [...(form.handlers ?? []), handler] }
}

/** One of the site's own handlers (story 503): its code is named, never edited here. */
export function addSiteHandler(form, run, name) {
  const handler = {
    key: crypto.randomUUID(),
    run,
    name: uniqueHandlerName(form, name),
    on: 'submit',
    settings: {},
  }
  return { ...form, handlers: [...(form.handlers ?? []), handler] }
}

export function removeHandler(form, index) {
  return { ...form, handlers: form.handlers.filter((_, at) => at !== index) }
}

const replace = (form, index, change) => ({
  ...form,
  handlers: form.handlers.map((handler, at) =>
    at === index ? { ...handler, ...change(handler) } : handler,
  ),
})

/** A new type takes none of the old one's settings: they would be refused as unknown. */
export const setHandlerType = (form, index, type) =>
  replace(form, index, () => ({ type, settings: {} }))

export const setHandlerName = (form, index, name) => replace(form, index, () => ({ name }))

export const setHandlerTrigger = (form, index, on) =>
  replace(form, index, () => ({ on: on === 'approve' ? 'approve' : 'submit' }))

/** An empty text or `undefined` removes the setting, so the file stays as short as it can. */
export const setHandlerSetting = (form, index, key, value) =>
  replace(form, index, (handler) => {
    const settings = { ...handler.settings }
    if (value === undefined || value === '') delete settings[key]
    else settings[key] = value
    return { settings }
  })

/** Settings only the file sets, named as a person would say them when one is refused. */
const FILE_ONLY_LABELS = {
  body: 'Message text',
  cc: 'Copy to',
  bcc: 'Blind copy to',
  from: 'Send from',
}

/**
 * Where a problem the server found is, in words: "Tell the team: E-mail design"
 * for `handler[0].settings.template`. A path elsewhere in the form is left as
 * it is.
 */
export function describeProblemPath(form, path, types = new Map()) {
  const found = /^handler\[(\d+)\](?:\.settings(?:\.([\w-]+))?|\.(name|on))?/.exec(path ?? '')
  if (!found) return path
  const index = Number(found[1])
  const handler = form.handlers?.[index]
  const name = handler?.name || `Handler ${index + 1}`
  if (found[3] === 'name') return `${name}: Name`
  if (found[3] === 'on') return `${name}: When it runs`
  if (!found[2]) return name
  const setting = handlerSettings(handler?.type, types.get(handler?.type)).find(
    (candidate) => candidate.key === found[2],
  )
  return `${name}: ${setting?.label ?? FILE_ONLY_LABELS[found[2]] ?? found[2]}`
}

/** The headers a send-to-URL handler keeps sealed on the site (story 304). */
export const secretHeaderNames = (handler) =>
  Object.entries(handler.settings?.headers ?? {})
    .filter(([, value]) => value && typeof value === 'object' && value.secret === true)
    .map(([name]) => name)

/** Names a header as secret, or with `secret` false takes it out. */
export const setSecretHeaderName = (form, index, name, secret) =>
  replace(form, index, (handler) => {
    const headers = { ...(handler.settings?.headers ?? {}) }
    if (secret) headers[name] = { secret: true }
    else delete headers[name]
    const settings = { ...handler.settings }
    if (Object.keys(headers).length > 0) settings.headers = headers
    else delete settings.headers
    return { settings }
  })
