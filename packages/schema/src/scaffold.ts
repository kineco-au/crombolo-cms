/**
 * The first file, and the repetitive edit.
 *
 * Schema-as-code means a type is a file somebody writes — which leaves a new
 * site with nothing to copy from, and leaves adding a property a matter of
 * remembering the vocabulary and inventing a uuid. These build the model, which
 * the definition writer turns into the file.
 */
import {
  type FormFieldSettings,
  type SchemaForm,
  type SchemaFormField,
  type SchemaWorkflow,
  WORKFLOW_KINDS,
  type WorkflowKind,
} from '@crombolo/core'
import { pascal } from './generate.ts'
import type { SchemaContentType, SchemaProperty, SchemaTab, SchemaTypeKind } from './model.ts'
import { allProperties } from './model.ts'

/** `articlePage` → `Article Page`, which is what the backoffice shows. */
export function nameFor(alias: string): string {
  const spaced = alias
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[-_]+/g, ' ')
    .trim()
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

export interface NewTypeOptions {
  alias: string
  kind?: SchemaTypeKind
  name?: string
  description?: string
  icon?: string
  /** May an item of this type sit at the root of the tree. */
  allowAtRoot?: boolean
  /** An element type: content with no URL, created in the Library. */
  element?: boolean
  /** The tab the scaffolded `title` goes in; absent means no properties at all. */
  tab?: string
  /** Aliases of the types it is composed of. */
  compose?: string[]
  /** Content types only: the aliases of the types allowed beneath it. */
  allowChildren?: string[]
  variesByCulture?: boolean
  variesBySegment?: boolean
  /** May it be created in the Library; elements always may. */
  library?: boolean
  /** Content types only: its children shown as a list, with this data type. */
  listView?: string
}

const DEFAULT_ICONS: Record<SchemaTypeKind, string> = {
  document: 'icon-document',
  media: 'icon-picture',
  member: 'icon-user',
}

/** What a form's type is drawn with unless it says another, as a form is. */
export const FORM_ICON = 'icon-notepad'

/** A type as a new site would write it: no keys (sync derives them, story 161), nothing else assumed. */
export function newType(
  options: NewTypeOptions,
  key: () => string | undefined = () => undefined,
): SchemaContentType {
  const kind = options.kind ?? 'document'
  const element = options.element === true
  const tabs: SchemaTab[] =
    options.tab === undefined
      ? []
      : [
          {
            name: options.tab,
            properties: [
              {
                key: key(),
                alias: 'title',
                name: 'Title',
                // An element has no page, so it has no heading either.
                description: element ? undefined : 'Shown as the page heading',
                type: 'textstring',
                mandatory: true,
                variesByCulture: options.variesByCulture === true,
                variesBySegment: options.variesBySegment === true,
                labelOnTop: false,
              },
            ],
            groups: [],
          },
        ]
  return {
    key: key(),
    alias: options.alias,
    name: options.name ?? nameFor(options.alias),
    description: options.description,
    icon: options.icon ?? DEFAULT_ICONS[kind],
    allowAtRoot: options.allowAtRoot === true,
    isElement: element,
    allowInLibrary: options.library === true,
    variesByCulture: options.variesByCulture === true,
    variesBySegment: options.variesBySegment === true,
    compositions: options.compose ?? [],
    allowChildren: kind === 'document' ? (options.allowChildren ?? []) : [],
    collection: kind === 'document' ? options.listView : undefined,
    cleanup: { prevent: false },
    properties: [],
    tabs,
  }
}

export interface AddPropertyOptions {
  alias: string
  /** A data type alias: built in, or one of `components/data-types/`. */
  type: string
  name?: string
  description?: string
  mandatory?: boolean
  /** Which tab to put it in; the first existing one, else `Content`. */
  tab?: string
  /** A form's or a member type's: only people allowed to see sensitive answers see it. */
  sensitive?: boolean
  /** A form's type: what it says of the field besides (story 740). */
  field?: FormFieldSettings
}

export type AddPropertyResult =
  | { ok: true; type: SchemaContentType; tab: string | null; property: SchemaProperty }
  | { ok: false; reason: string }

/** Why a form's field's settings are not taken. */
export const notAForm = (alias: string) =>
  `"${alias}" is not a form's type, so its properties take no choices, limits, autocomplete or condition`

/**
 * Appends a property, at the end of a tab or of a form's type, which has none, because order in the file is order
 * in the editor. Nothing is removed and nothing is reordered: this is an edit a
 * person should be able to read in a diff.
 */
export function addProperty(
  type: SchemaContentType,
  options: AddPropertyOptions,
  key: () => string | undefined = () => undefined,
): AddPropertyResult {
  if (allProperties(type).some((p) => p.alias === options.alias))
    return { ok: false, reason: `"${type.alias}" already has a property "${options.alias}"` }

  const property: SchemaProperty = {
    key: key(),
    alias: options.alias,
    name: options.name ?? nameFor(options.alias),
    description: options.description,
    type: options.type,
    mandatory: options.mandatory === true,
    variesByCulture: false,
    variesBySegment: false,
    labelOnTop: false,
    ...(options.sensitive ? { sensitive: true } : {}),
    ...(options.field && Object.keys(options.field).length > 0 ? { formField: options.field } : {}),
  }
  if (property.formField && !type.formType) return { ok: false, reason: notAForm(type.alias) }

  if (type.formType) {
    if (options.tab)
      return { ok: false, reason: `"${type.alias}" is a form's type, which has no tabs` }
    const next = { ...type, properties: [...type.properties, property] }
    return { ok: true, type: next, tab: null, property }
  }
  const wanted = options.tab ?? type.tabs[0]?.name ?? 'Content'
  const existing = type.tabs.find((tab) => tab.name === wanted)
  const tabs = existing
    ? type.tabs.map((tab) =>
        tab === existing ? { ...tab, properties: [...tab.properties, property] } : tab,
      )
    : [...type.tabs, { name: wanted, properties: [property], groups: [] }]
  return { ok: true, type: { ...type, tabs }, tab: wanted, property }
}

/** A form's type to start from (story 740), asking for a name and an email address. */
export function newFormType(
  options: Pick<NewTypeOptions, 'alias' | 'name' | 'description' | 'icon' | 'compose'>,
): SchemaContentType {
  const asked = (alias: string, name: string, type: string): SchemaProperty => ({
    alias,
    name,
    type,
    mandatory: true,
    variesByCulture: false,
    variesBySegment: false,
    labelOnTop: false,
    formField: { autocomplete: alias },
  })
  return {
    ...newType({ ...options, icon: options.icon ?? FORM_ICON }),
    formType: {},
    properties: [asked('name', 'Name', 'textstring'), asked('email', 'Email', 'email')],
  }
}

const field = (
  alias: string,
  type: string,
  caption: string,
  autocomplete: string,
): SchemaFormField => ({
  alias,
  type,
  caption,
  mandatory: true,
  sensitive: false,
  autocomplete,
  values: [],
  accept: [],
})

/** A form to start from (story 161): one page asking for a name and an email address, kept as entries. */
export function newForm(alias: string, name?: string): SchemaForm {
  return {
    alias,
    name: name ?? nameFor(alias),
    storeEntries: true,
    requiresApproval: false,
    honeypot: true,
    pages: [
      {
        groups: [
          {
            columns: 1,
            fields: [
              field('name', 'shortAnswer', 'Name', 'name'),
              field('email', 'email', 'Email', 'email'),
            ],
          },
        ],
      },
    ],
    handlers: [],
  }
}

export interface NewWorkflowOptions {
  alias: string
  name?: string
  /** The content types it covers, by alias. */
  contentTypes?: string[]
  /** Story 673: the kinds it covers all of. */
  kinds?: WorkflowKind[]
  /** The user groups who approve, by alias; editors when absent. */
  approvers?: string[]
}

/** An approval workflow to start from (story 161): one stage, approved by one of its approvers. */
export function newWorkflow(options: NewWorkflowOptions): SchemaWorkflow {
  return {
    alias: options.alias,
    name: options.name ?? nameFor(options.alias),
    appliesTo: {
      branches: [],
      contentTypes: options.contentTypes ?? [],
      ...(options.kinds?.length
        ? { kinds: WORKFLOW_KINDS.filter((k) => options.kinds?.includes(k)) }
        : {}),
    },
    publishersMaySkip: false,
    selfApproval: 'refused',
    comments: 'optional',
    unpublish: false,
    onChange: 'keep',
    stages: [
      {
        alias: 'approval',
        name: 'Approval',
        approvers: options.approvers ?? ['editor'],
        required: 'one',
        next: [],
        sendBack: 'editor',
      },
    ],
  }
}

export interface ViewScaffoldOptions {
  /** The type is a TypeScript definition beside the template, which is typed from it (story 499). */
  beside?: boolean
}

/**
 * A block's component (story 184): the file of its alias under `components/content-types/`, which
 * `<Blocks>` renders an element type's blocks with, typed by the interface
 * `crombolo generate` writes for it.
 */
export function blockScaffold(type: SchemaContentType, options: ViewScaffoldOptions = {}): string {
  const name = pascal(type.alias)
  const shown = allProperties(type).find(
    (property) => property.type === 'textstring' || property.type === 'textarea',
  )
  const body = shown ? `{content.text('${shown.alias}')}` : `{content.contentType.alias}`
  const [from, typed] = options.beside
    ? [`import type { ${type.alias} } from './${type.alias}.type.ts'`, `typeof ${type.alias}`]
    : [`import type { ${name} } from '../../schema/content-types'`, name]
  return `import type { BlockProps } from '@crombolo/crombolo'
${from}

export default function ${name}Block({ content }: BlockProps<${typed}>) {
  return <div class="block-${type.alias}">${body}</div>
}
`
}

/** The view a scaffolded content type points at, if it has not got one yet. */
export function viewScaffold(type: SchemaContentType, options: ViewScaffoldOptions = {}): string {
  const from = options.beside
    ? `import type { ${type.alias} } from './${type.alias}.type.ts'\n`
    : ''
  const props = options.beside ? `PageProps<typeof ${type.alias}>` : 'PageProps'
  const rendered = allProperties(type)
    .filter((property) => property.type === 'textstring' || property.type === 'textarea')
    .slice(0, 2)
  const body = rendered
    .map((property) =>
      property.alias === 'title'
        ? `        <h1>{model.text('title')}</h1>`
        : `        <p>{model.text('${property.alias}')}</p>`,
    )
    .join('\n')
  return `import type { PageProps } from '@crombolo/crombolo'
${from}
export default function ${nameFor(type.alias).replace(/\s+/g, '')}({ model, culture }: ${props}) {
  return (
    <html lang={culture ?? 'en'}>
      <body>
${body || `        <h1>{model.name}</h1>`}
      </body>
    </html>
  )
}
`
}

/**
 * A form's component (story 096): draws the form as `<Form>` does by itself, every page,
 * group and field placed, ready to lay out. Typed from the form's file where `from`, its
 * import path from the component, is given; `default.tsx`, for any form, where it is not.
 */
export function formComponentScaffold(alias: string | undefined, from?: string): string {
  const typed = alias && from
  const name = alias ? `${alias.charAt(0).toUpperCase()}${alias.slice(1)}` : 'AnyForm'
  return `import { FormGroup, type FormLayoutProps, FormPage } from '@crombolo/crombolo'
${typed ? `import type { ${alias} } from '${from}'\n` : ''}
export default function ${name}({ pages, submit, library }: ${typed ? `FormLayoutProps<typeof ${alias}>` : 'FormLayoutProps'}) {
  return (
    <>
      {library?.heading ? <h2 class="crombolo-form__heading">{library.heading}</h2> : null}
      {library?.introduction ? (
        <div class="crombolo-form__introduction">{library.introduction}</div>
      ) : null}
      {pages.map((page) => (
        <FormPage page={page}>
          {page.groups.map((group) => (
            <FormGroup group={group}>{group.fields}</FormGroup>
          ))}
        </FormPage>
      ))}
      {submit}
    </>
  )
}
`
}
