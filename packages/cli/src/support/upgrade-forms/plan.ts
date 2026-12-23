/**
 * Converts a site's forms as they were before 0.109.0 (story 751), each `.form.ts` into a type, a
 * form and an action, with what they share. A form that cannot be converted whole is left, every
 * file of it as it was, with the reason. Planned in full before anything is written.
 * docs/packaging-and-upgrades.md, "Forms as they were before".
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, posix, relative, sep } from 'node:path'
import {
  type AskedField,
  allFormFields,
  extensionFieldName,
  isValidEmail,
  LIBRARY_FORM_BLOCK_KEY,
  libraryFormId,
  libraryFormRecipients,
  type SchemaForm,
  withBracedFormWords,
} from '@crombolo/core'
import {
  askedFields,
  builtInDefinitions,
  type DefinitionPlaces,
  definitionPath,
  FORM_EXTENSION,
  FORMS_DIR,
  formFilesAmong,
  formTypeProblems,
  type LoadedSchema,
  loadSchemaDirectory,
  parseDefinitionModule,
  printDefinition,
  type SchemaContentType,
  type SchemaDataType,
  type SchemaSet,
  siteFormPath,
  siteFormsAmong,
  siteFormText,
  tagOf,
  typeFileKey,
} from '@crombolo/schema'
import {
  type CromboloConfig,
  type ExtensionOffer,
  extensionOffers,
  type FormsBefore,
  type FormsBeforeHeld,
  formsBefore,
  hasFormsBefore,
} from '@crombolo/server'
import { type ActionMade, actionOf, HANDLER_MODULE, type SiteFunction } from './action.ts'
import {
  type ClassNamed,
  classesNamed,
  type FormTag,
  formTags,
  importsIn,
  movedText,
  reached,
  type SiteFiles,
  siteFiles,
  specifierTo,
  targetsOf,
  withoutSubmission,
  withoutUnread,
} from './code.ts'
import { componentMarkup, isScaffold } from './component.ts'
import {
  ANY_FORM_TYPES,
  extensionKinds,
  namesExtensions,
  offeredFor,
  withOfferedFields,
} from './extensions.ts'
import {
  cannotRun,
  configWithJobs,
  HANDLER_MODULE_TEXT,
  HandlerCode,
  handlerText,
  INSIDE,
  jobsText,
  type TypedBy,
} from './handlers.ts'
import { FormLeft } from './left.ts'
import { libraryBlockText, libraryBlockType } from './library.ts'
import { FIELD_MODULE_TEXT, FORM_VALUES, FormMarkupWriter } from './markup.ts'
import { answered, DECIMAL, formTypeOf } from './type.ts'
import { quoted, Words } from './words.ts'

/** A form that is converted, and each file it becomes. */
export interface ConvertedForm {
  form: string
  name: string
  file: string
  becomes: string[]
  /** What it had that is not carried over, or is done another way. */
  notes: string[]
}

/** A form that is left as it is, why, and what to write in its place. */
export interface LeftForm {
  form: string
  file: string
  reason: string
  write: string
}

/** What stops every form's conversion until someone settles it. */
export interface FormsStop {
  kind: 'workspace' | 'run' | 'library'
  /** The workspace, the run's id, or the Library form. */
  name: string
  message: string
}

export interface FormsPlan {
  found: FormsBefore
  converts: ConvertedForm[]
  left: LeftForm[]
  stops: FormsStop[]
  classes: ClassNamed[]
  /** The Library forms that become elements of `libraryType`. */
  library: { type: string | null; forms: Array<{ key: string; name: string; form: string }> }
  /** What the operator should look at beside. */
  notes: string[]
  /** Every file written, by its path from the site, and its text. */
  writes: Map<string, string>
  /** Every file taken away. */
  removes: string[]
}

const posixPath = (path: string) => path.split(sep).join('/')
const COMPONENTS = 'components/'
const BY_HAND = 'the form by hand, as docs/forms.md, “A form as a component”, describes'

const pageKeys = (forms: readonly SchemaForm[]) =>
  forms.flatMap((form) => (form.redirectTo ? [form.redirectTo] : []))

/** A site's definitions as the upgrade reads them: a form of before with an extension's field or handler too. */
export const loadWithFormsBefore = (config: CromboloConfig): LoadedSchema =>
  loadSchemaDirectory(config.schemaDir, {
    formTypes: ANY_FORM_TYPES,
    componentsDir: config.componentsDir,
  })

/** The pages a site's forms send a visitor to, whose addresses their actions are written with. */
export const pagesFormsGoTo = (config: CromboloConfig): string[] =>
  hasFormsBefore(formsBefore(config)) ? pageKeys(loadWithFormsBefore(config).set.forms ?? []) : []

/** What the site's extensions offer; none is asked where no form has a field or a handler of one. */
export const offersForForms = async (config: CromboloConfig): Promise<ExtensionOffer[]> =>
  hasFormsBefore(formsBefore(config)) &&
  namesExtensions(loadWithFormsBefore(config).set.forms ?? [])
    ? extensionOffers(config, undefined)
    : []

/** Everything of one form that is written. */
interface Written {
  form: SchemaForm
  was: string
  alias: string
  type: SchemaContentType
  typeFile: string
  formFile: string
  writes: Map<string, string>
  removes: string[]
  action: ActionMade | undefined
  helpers: boolean
  decimal: boolean
  notes: string[]
}

class Planner {
  readonly #config: CromboloConfig
  readonly #held: FormsBeforeHeld
  readonly #offers: readonly ExtensionOffer[]
  readonly #loaded: LoadedSchema
  readonly #set: SchemaSet
  readonly #code: SiteFiles
  readonly #styles: SiteFiles
  readonly #handlers: HandlerCode
  readonly #found: FormsBefore
  /** Each form by its file. */
  readonly #forms = new Map<string, SchemaForm>()
  readonly #left = new Map<string, LeftForm>()
  readonly #jobsName: string
  readonly #library: boolean

  constructor(config: CromboloConfig, held: FormsBeforeHeld, offers: readonly ExtensionOffer[]) {
    this.#config = config
    this.#held = held
    this.#offers = offers
    this.#found = formsBefore(config)
    this.#loaded = loadWithFormsBefore(config)
    this.#set = this.#loaded.set
    const { code, styles } = siteFiles(config)
    this.#code = code
    this.#styles = styles
    this.#handlers = new HandlerCode(code, this.#found.handlers)
    const isItem = (name: string) => held.items?.has(name.toLowerCase()) ?? false
    for (const form of this.#set.forms ?? []) {
      const file = this.#loaded.files.get(`form:${form.alias}`)
      if (file) this.#forms.set(this.#path(file), withBracedFormWords(form, isItem))
    }
    this.#jobsName = this.#freeJobs()
    this.#library =
      held.library.length > 0 ||
      [...code].some(([file, source]) => this.#elementOf(file, source) !== undefined)
  }

  #path(file: string): string {
    return posixPath(relative(this.#config.siteDir, file))
  }

  #exists(path: string): boolean {
    return existsSync(join(this.#config.siteDir, path))
  }

  /** A name for the jobs' module that neither the config nor `jobs/` has. */
  #freeJobs(): string {
    const taken = Object.keys((this.#config as { jobs?: Record<string, unknown> }).jobs ?? {})
    for (let n = 0; ; n++) {
      const name = n === 0 ? 'forms' : n === 1 ? 'formHandlers' : `formHandlers${n}`
      if (!taken.includes(name) && !this.#exists(`jobs/${name}.ts`)) return name
    }
  }

  #config$(): string | undefined {
    return this.#code.get('crombolo.config.ts')
  }

  /** The form a content file's element is written against: `element(contactUs, { … })`. */
  #elementOf(file: string, source: string): string | undefined {
    const subject = /\bexport\s+default\s+element\(\s*([\w$]+)/.exec(source)?.[1]
    if (!subject) return undefined
    const from = importsIn(file, source).find(({ names }) => names.some(({ as }) => as === subject))
    return from?.target?.endsWith(FORM_EXTENSION) ? from.target : undefined
  }

  #leave(file: string, form: string, { reason, write }: FormLeft) {
    if (!this.#left.has(file)) this.#left.set(file, { form, file, reason, write })
  }

  #aliasOf(file: string): string {
    return this.#forms.get(file)?.alias ?? posix.basename(file, FORM_EXTENSION)
  }

  /** Leaves each form whose file or whose use on a page cannot be followed. */
  #leaveWhereUsed() {
    for (const file of this.#found.forms) {
      if (this.#forms.has(file)) continue
      const problem = this.#loaded.problems.find((one) => one.file === file)
      this.#leave(
        file,
        this.#aliasOf(file),
        new FormLeft(
          `it cannot be read: ${problem?.message ?? 'another form has its alias'}`,
          'the form so that `crombolo types check` passes on the release before, then run this again',
        ),
      )
    }
    for (const [page, source] of this.#code) {
      const imports = importsIn(page, source)
      const tags = formTags(source)
      const formOf = (expression: string) =>
        imports.find(
          ({ names, target }) =>
            names.some(({ as }) => as === expression) && target?.endsWith(FORM_EXTENSION),
        )?.target
      for (const tag of tags) {
        const others = [...tag.attributes.keys()].filter(
          (name) => !['form', 'submission', 'key'].includes(name),
        )
        // A page a picked form is already handed values on is one written for the forms of now.
        const gives = tag.spread
          ? ['attributes it does not name']
          : others.filter((name) => name !== 'values' || formOf(tag.attributes.get('form') ?? ''))
        if (gives.length === 0) continue
        const only = formOf(tag.attributes.get('form') ?? '')
        const left = new FormLeft(
          `${page} gives \`<Form>\` ${gives.map((name) => (tag.spread ? name : `\`${name}\``)).join(', ')}`,
          "what that did in the form's own markup, `<Form>` with its `form` and no more, and then run this again",
        )
        for (const file of only ? [only] : this.#forms.keys())
          this.#leave(file, this.#aliasOf(file), left)
      }
      if (page.startsWith('handlers/') || this.#elementOf(page, source)) continue
      for (const { names, target } of imports) {
        if (!target?.endsWith(FORM_EXTENSION) || !this.#forms.has(target)) continue
        const form = this.#forms.get(target) as SchemaForm
        if (page === this.#ownComponent(form)) continue
        const body = source.replace(/^[ \t]*import\s[\s\S]*?from\s*['"][^'"\n]+['"];?[ \t]*$/gm, '')
        for (const { as } of names) {
          const uses = body.match(new RegExp(`\\b${as}\\b`, 'g'))?.length ?? 0
          const drawn = tags.filter((tag) => tag.empty && tag.attributes.get('form') === as).length
          if (uses !== drawn)
            this.#leave(
              target,
              form.alias,
              new FormLeft(
                `${page} imports its definition, and does more with it than \`<Form form={${as}} />\``,
                `${page} without the definition, which a form no longer has, and then run this again`,
              ),
            )
        }
      }
    }
  }

  /** A form's own component, by its path from the site. */
  #ownComponent(form: SchemaForm): string | undefined {
    const name = `${form.alias}.tsx`
    const found = [...this.#code.keys()].filter(
      (path) => path.startsWith(`${COMPONENTS}${FORMS_DIR}/`) && posix.basename(path) === name,
    )
    return found.sort()[0]
  }

  /** `default.tsx`, where it draws forms by its own markup. */
  #sharedComponent(): { file: string; source: string } | undefined {
    const file = `${COMPONENTS}${FORMS_DIR}/default.tsx`
    const source = this.#code.get(file)
    return source !== undefined && !isScaffold(source) ? { file, source } : undefined
  }

  /** A name for a form's type that no type, data type or built-in definition has. */
  #typeAlias(form: SchemaForm, taken: ReadonlySet<string>): string {
    const names = new Set([
      ...taken,
      ...this.#set.contentTypes.map(({ alias }) => alias),
      ...(this.#set.memberTypes ?? []).map(({ alias }) => alias),
      ...(this.#set.mediaTypes ?? []).map(({ alias }) => alias),
      ...this.#set.dataTypes.map(({ alias }) => alias),
      ...builtInDefinitions().keys(),
    ])
    const free = (alias: string) =>
      ![...names].some((one) => one.toLowerCase() === alias.toLowerCase()) &&
      !this.#exists(`${COMPONENTS}content-types/${alias}.type.ts`) &&
      !this.#exists(`${COMPONENTS}content-types/${alias}.tsx`)
    for (let n = 0; ; n++) {
      const alias =
        n === 0 ? form.alias : `${form.alias}${n === 1 ? 'Form' : n === 2 ? 'Answers' : `Form${n}`}`
      if (free(alias)) return alias
    }
  }

  #decimal(): SchemaDataType {
    const own = this.#set.dataTypes.find((one) => one.editor === DECIMAL.editor)
    if (own && Object.keys(own.config).length === 0) return own
    const taken = new Set(this.#set.dataTypes.map(({ alias }) => alias))
    return taken.has(DECIMAL.alias) ? { ...DECIMAL, alias: 'formDecimalNumber' } : DECIMAL
  }

  /** The module that draws a field around an input, or a name for it where another file has that. */
  #fieldModule(): string {
    const free = ['form-field', 'form-field-parts', 'form-field-drawn']
      .map((name) => `${COMPONENTS}shared/${name}.tsx`)
      .find((file) => {
        const there = this.#code.get(file)
        return (
          there === undefined ||
          ['function Field(', 'const asked =', 'const follows ='].every((one) =>
            there.includes(one),
          )
        )
      })
    return free ?? `${COMPONENTS}shared/form-field.tsx`
  }

  #places(extra: ReadonlyMap<string, string>): DefinitionPlaces {
    const { schemaDir, componentsDir } = this.#config
    return {
      schemaDir,
      componentsDir,
      builtIns: builtInDefinitions(),
      fileOf: (kind, alias) =>
        extra.get(alias) ??
        this.#loaded.files.get(
          kind === 'data' ? `data-type:${alias}` : typeFileKey('document', alias),
        ),
    }
  }

  /** A form's words and comments that its file had and what it becomes does not. */
  #comments(file: string, source: string): { above: string; notes: string[] } {
    const count = (text: string) =>
      text.match(/(?<![:\w])\/\/[^\n]*|\/\*[\s\S]*?\*\//g)?.length ?? 0
    try {
      const module = parseDefinitionModule(source)
      const leading = module.definitions[0]?.leading ?? []
      const lost = count(source) - leading.length
      return {
        above: leading.map(({ text }) => `${text}\n`).join(''),
        notes:
          lost > 0
            ? [
                `${lost} comment${lost === 1 ? '' : 's'} inside ${file} ${lost === 1 ? 'is' : 'are'} not carried over`,
              ]
            : [],
      }
    } catch {
      return { above: '', notes: [] }
    }
  }

  #convert(was: string, written: SchemaForm, taken: ReadonlySet<string>): Written {
    const form = withOfferedFields(written, this.#offers)
    const { schemaDir, componentsDir } = this.#config
    const source = readFileSync(join(this.#config.siteDir, was), 'utf8')
    const id = libraryFormId(form)
    const library = this.#held.library.filter(({ formKey }) => formKey === id)
    const wrong = library.flatMap(({ recipients }) =>
      recipients.flatMap((list) => libraryFormRecipients(list).filter((one) => !isValidEmail(one))),
    )
    if (wrong.length > 0)
      throw new FormLeft(
        `a Library form of it is e-mailed to "${wrong[0]}", which is more than an address`,
        'the address alone on the Library form, then run this again',
      )

    const alias = this.#typeAlias(form, taken)
    const decimal = this.#decimal()
    const type = formTypeOf(form, alias)
    for (const property of type.properties)
      if (property.type === DECIMAL.alias) property.type = decimal.alias
    const usesDecimal = type.properties.some((property) => property.type === decimal.alias)
    const set: SchemaSet = {
      ...this.#set,
      forms: [],
      dataTypes: this.#set.dataTypes.some((one) => one.alias === decimal.alias)
        ? this.#set.dataTypes
        : [...this.#set.dataTypes, decimal],
      contentTypes: [...this.#set.contentTypes, type],
    }
    const [problem] = formTypeProblems(set, type)
    if (problem)
      throw new FormLeft(
        `a form's type cannot say what it does: ${[problem.path, problem.message].filter(Boolean).join(': ')}`,
        BY_HAND,
      )
    this.#sameLimits(form, askedFields(set, type))

    const typeFile = definitionPath({ componentsDir, schemaDir }, 'form', alias)
    const decimalFile = definitionPath({ componentsDir, schemaDir }, 'data', decimal.alias)
    const { above, notes } = this.#comments(was, source)
    const printed = printDefinition(
      'form',
      type,
      typeFile,
      this.#places(
        new Map([
          [decimal.alias, this.#loaded.files.get(`data-type:${decimal.alias}`) ?? decimalFile],
        ]),
      ),
    )
    const writes = new Map([
      [
        this.#path(typeFile),
        withKinds(printed, form).replace(/\nexport const /, `\n${above}export const `),
      ],
    ])

    const item = this.#held.items
    const words = new Words((key) => item?.has(key.toLowerCase()) ?? true)
    const writer = new FormMarkupWriter({
      form,
      words,
      handed: this.#library,
      fieldModule: this.#fieldModule().slice(COMPONENTS.length),
    })
    const folder = posix.dirname(was.slice(`${COMPONENTS}${FORMS_DIR}/`.length))
    const at = { alias: form.alias, folder: folder === '.' ? '' : folder }
    const formFile = `${COMPONENTS}${siteFormPath(at)}`
    const own = this.#ownComponent(form)
    const component = own
      ? { file: own, source: this.#code.get(own) as string }
      : this.#sharedComponent()
    const markup =
      component && !isScaffold(component.source)
        ? componentMarkup(
            form,
            allFormFields(form),
            {
              source: component.source,
              drops: (from) => reached(component.file, from) === was,
              follows: (from) => {
                const target = reached(component.file, from)
                return target ? specifierTo(formFile, target) : from
              },
            },
            writer,
            tagOf(form.alias),
          )
        : writer.markup()

    const goTo = form.redirectTo ? this.#held.addresses.get(form.redirectTo) : undefined
    if (form.redirectTo && !goTo)
      throw new FormLeft(
        `it sends a visitor to the page ${form.redirectTo}, which is not published on this site, so its address is not known`,
        "`entry.accept({ redirectTo: '/…' })` in the form's action, with the page's address",
      )
    const action = actionOf({
      form,
      type: { alias, file: this.#path(typeFile).slice(COMPONENTS.length) },
      ...(goTo ? { goTo } : {}),
      handed: this.#library,
      handedOnApproval: library.some(({ recipients }) => recipients.length > 0),
      siteFunction: (run) => this.#siteFunction(run),
    })
    if (goTo) notes.push(`goes on to ${goTo}, the page's address now, written in its action`)
    if (action) {
      const file = `${COMPONENTS}${action.file}`
      if (this.#exists(file))
        throw new FormLeft(
          `${file} is already there, where its action goes`,
          `${file} under another name, then run this again`,
        )
      if (action.jobs.length > 0 && !this.#jobsConfig())
        throw new FormLeft(
          'crombolo.config.ts lists its jobs in a way this cannot add to',
          `\`jobs: { ${this.#jobsName} }\` in crombolo.config.ts as a plain list, then run this again`,
        )
      writes.set(file, action.text)
      notes.push(...action.notes)
    }
    if (!form.honeypot) notes.push('has the hidden field for spam, which it did without')

    const text = siteFormText({
      ...at,
      name: form.name,
      ...(form.key ? { key: form.key } : {}),
      type: { alias, file: this.#path(typeFile).slice(COMPONENTS.length) },
      asks: answered(form).map((field) => field.alias),
      names: false,
      ...(action?.name ? { action: { name: action.name, file: action.file } } : {}),
      ...(this.#library ? { values: [...FORM_VALUES] } : {}),
      markup,
    })
    const read = siteFormsAmong(
      formFilesAmong(new Map([[formFile.slice(COMPONENTS.length), text]])),
      set,
    )
    if (read.forms.length !== 1)
      throw new FormLeft(
        `its component would not read back: ${read.problems[0]?.message ?? 'no form was found in it'}`,
        BY_HAND,
      )
    writes.set(formFile, text)
    return {
      form,
      was,
      alias,
      type,
      typeFile: this.#path(typeFile),
      formFile,
      writes,
      removes: [was, ...(own && own !== formFile ? [own] : [])],
      action,
      helpers: writer.helpers.size > 0,
      decimal: usesDecimal,
      notes,
    }
  }

  /** Refuses a type whose data type of the site's own says more than the form's field did. */
  #sameLimits(form: SchemaForm, asked: readonly AskedField[]) {
    for (const field of answered(form)) {
      const now = asked.find(({ alias }) => alias === field.alias)
      const differs =
        now?.maxlength !== field.maxlength ||
        (field.type !== 'date' && (now?.min !== field.min || now?.max !== field.max)) ||
        now?.whole === true ||
        now?.step !== undefined ||
        now?.time === true ||
        (now?.accept ?? []).join() !== field.accept.join()
      if (differs)
        throw new FormLeft(
          `the site's own data type for "${field.alias}" has limits the form's field had not`,
          BY_HAND,
        )
    }
  }

  #siteFunction(run: string): SiteFunction {
    const found = this.#handlers.named(run, this.#jobsName)
    const cannot = cannotRun(found)
    if (cannot)
      throw new FormLeft(
        cannot,
        "the e-mail with `site().email.send` and a `template`, in the form's action",
      )
    return found
  }

  #jobsConfig(): string | undefined {
    const source = this.#config$()
    return source === undefined
      ? undefined
      : configWithJobs(source, this.#jobsName, `./jobs/${this.#jobsName}.ts`)
  }

  #stops(): FormsStop[] {
    const { runs, library } = this.#held
    const before = hasFormsBefore(this.#found)
    // On a site whose code is converted, a workspace's own form is one of now.
    const workspaces = this.#held.workspaces.flatMap(({ workspace, files }) => {
      const were = files.filter(
        (file) => before || file.endsWith(FORM_EXTENSION) || file.startsWith('site/handlers/'),
      )
      return were.length > 0 ? [{ workspace, files: were }] : []
    })
    const elements = before
      ? []
      : this.#set.contentTypes.some(({ key }) => key === LIBRARY_FORM_BLOCK_KEY)
        ? []
        : library.map(
            ({ key, name }): FormsStop => ({
              kind: 'library',
              name: key,
              message: `the Library form "${name}" has no type in the site's code to become an element of: convert the site's forms on a copy that has it, and deploy that`,
            }),
          )
    return [
      ...elements,
      ...workspaces.map(
        ({ workspace, files }): FormsStop => ({
          kind: 'workspace',
          name: workspace,
          message: `the workspace "${workspace}" changes ${files.join(', ')}: merge it on the release before, or undo the change`,
        }),
      ),
      ...runs.map(
        ({ id, form, handler, running }): FormsStop => ({
          kind: 'run',
          name: id,
          message: running
            ? `"${handler}" of the form "${form}" is running (${id}): wait until it is done`
            : `"${handler}" of the form "${form}" is still waiting (${id}): let it finish on the release before, or drop it with \`crombolo jobs drop ${id}\``,
        }),
      ),
    ]
  }

  /** The kinds of field extensions added to the forms of before, and make for those converted. */
  #extensionKinds(): string[] {
    const now = this.#set.contentTypes.flatMap((type) =>
      type.properties.flatMap(
        ({ formField }) => extensionFieldName(formField?.extension?.name ?? '')?.field ?? [],
      ),
    )
    return [...new Set([...[...this.#forms.values()].flatMap(extensionKinds), ...now])]
  }

  plan(): FormsPlan {
    const plan: FormsPlan = {
      found: this.#found,
      converts: [],
      left: [],
      stops: this.#stops(),
      classes: classesNamed(
        [...this.#styles, ...[...this.#code].filter(([file]) => file.startsWith(COMPONENTS))],
        [...this.#forms.values()].some((form) => form.stepPages && form.pages.length > 1) ||
          [...this.#code].some(
            ([file, source]) =>
              file.startsWith(`${COMPONENTS}${FORMS_DIR}/`) && source.includes('<FormStep'),
          ),
        this.#extensionKinds(),
      ),
      library: {
        type: null,
        forms: this.#held.library.map(({ key, name, formKey }) => ({ key, name, form: formKey })),
      },
      notes: [],
      writes: new Map(),
      removes: [],
    }
    if (!hasFormsBefore(this.#found)) return plan

    this.#leaveWhereUsed()
    const done: Written[] = []
    const taken = new Set<string>()
    for (const [file, form] of this.#forms) {
      if (this.#left.has(file)) continue
      try {
        const written = this.#convert(file, form, taken)
        taken.add(written.alias)
        done.push(written)
      } catch (error) {
        if (!(error instanceof FormLeft)) throw error
        this.#leave(file, form.alias, error)
      }
    }
    plan.left = [...this.#left.values()].sort((a, b) => (a.file < b.file ? -1 : 1))
    this.#shared(plan, done)
    plan.converts = done.map((one) => ({
      form: one.form.alias,
      name: one.form.name,
      file: one.was,
      becomes: [...one.writes.keys()],
      notes: one.notes,
    }))
    return plan
  }

  /** What the converted forms share, and what of the site follows them. */
  #shared(plan: FormsPlan, done: readonly Written[]) {
    const { writes } = plan
    const removes = new Set<string>()
    for (const one of done) {
      for (const [file, text] of one.writes) writes.set(file, text)
      for (const file of one.removes) if (!one.writes.has(file)) removes.add(file)
    }
    if (done.some(({ decimal }) => decimal)) {
      const decimal = this.#decimal()
      if (!this.#loaded.files.has(`data-type:${decimal.alias}`)) {
        const file = definitionPath(this.#config, 'data', decimal.alias)
        writes.set(
          this.#path(file),
          printDefinition('data', decimal, file, this.#places(new Map())),
        )
      }
    }
    if (done.some(({ helpers }) => helpers) && !this.#code.has(this.#fieldModule()))
      writes.set(this.#fieldModule(), FIELD_MODULE_TEXT)
    const type = this.#libraryType(plan, done)
    this.#handlersOf(plan, done, removes)
    this.#pages(plan, done, type)
    const shared = this.#sharedComponent()
    const scaffold = this.#code.get(`${COMPONENTS}${FORMS_DIR}/default.tsx`)
    if (done.length > 0 && (shared || scaffold))
      plan.notes.push(
        'components/forms/default.tsx draws no form of the site’s now, and one written for `pages` can draw none made later: delete it, or write it for `fields`',
      )
    plan.removes = [...removes].sort()
  }

  /** The element type of the site's Library forms, where it has any. */
  #libraryType(plan: FormsPlan, done: readonly Written[]): string | undefined {
    if (!this.#library || done.length === 0) return undefined
    const there = this.#set.contentTypes.find(({ key }) => key === LIBRARY_FORM_BLOCK_KEY)
    if (there) {
      plan.library.type = there.alias
      return there.alias
    }
    const names = new Set([
      ...this.#set.contentTypes.map(({ alias }) => alias.toLowerCase()),
      ...done.map(({ alias }) => alias.toLowerCase()),
    ])
    const free = (alias: string) =>
      !names.has(alias.toLowerCase()) && !this.#exists(`${COMPONENTS}content-types/${alias}.tsx`)
    const alias =
      ['formBlock', 'libraryForm'].find(free) ??
      Array.from({ length: 100 }, (_, n) => `libraryForm${n + 2}`).find(free)
    if (!alias) return undefined
    const file = definitionPath(this.#config, 'block', alias)
    plan.writes.set(
      this.#path(file),
      printDefinition('block', libraryBlockType(alias), file, this.#places(new Map())),
    )
    plan.writes.set(
      this.#path(file).replace(/\.type\.ts$/, '.tsx'),
      libraryBlockText(alias, tagOf(alias)),
    )
    plan.library.type = alias
    return alias
  }

  /** Moves the code the forms ran, and queues it as jobs; what a form left behind still runs stays. */
  #handlersOf(plan: FormsPlan, done: readonly Written[], removes: Set<string>) {
    const { writes } = plan
    const runsOf = (form: SchemaForm) =>
      [form.validator, ...form.handlers.map(({ run }) => run)]
        .filter((run): run is string => Boolean(run))
        .map((run) => `handlers/${run.split('#')[0]}`)
    const reach = (files: readonly string[]) =>
      new Set(files.flatMap((file) => [...this.#handlers.reach(file)]))
    const kept = reach(
      [...this.#left.keys()].flatMap((file) => {
        const form = this.#forms.get(file)
        // One that cannot be read may run any of them.
        return form ? runsOf(form) : this.#found.handlers
      }),
    )
    const used = reach(done.flatMap(({ form }) => runsOf(form)))
    const moving = this.#found.handlers.filter(
      (file) => used.has(file) || (this.#left.size === 0 && !kept.has(file)),
    )
    if (moving.length === 0) return
    const place = (file: string) => this.#handlers.place(file)
    const typed: TypedBy[] = done.map(({ form, was, alias, typeFile }) => ({
      was,
      alias: form.alias,
      type: { alias, file: typeFile },
      uploads: allFormFields(form)
        .filter((field) => field.type === 'fileUpload' && !field.multiple)
        .map((field) => field.alias),
    }))
    const inside = moving.some((file) => this.#handlers.inside(file))
    const helper = inside ? `${INSIDE}${HANDLER_MODULE}` : `jobs/handlers/${HANDLER_MODULE}`
    for (const file of moving) {
      const source = this.#code.get(file)
      const text =
        source === undefined
          ? readFileSync(join(this.#config.siteDir, file), 'utf8')
          : handlerText(file, source, place, typed, helper)
      writes.set(place(file), text)
      if (!kept.has(file)) removes.add(file)
    }
    writes.set(helper, HANDLER_MODULE_TEXT)
    const jobs = new Map(
      done.flatMap(({ action }) => (action?.jobs ?? []).map((run) => [run.job, run])),
    )
    if (jobs.size > 0) {
      const file = `jobs/${this.#jobsName}.ts`
      writes.set(file, jobsText(file, [...jobs.values()], helper))
      writes.set('crombolo.config.ts', this.#jobsConfig() as string)
    }
    // Whatever else of the site imports one that moved follows it.
    const moved = (path: string) =>
      removes.has(path) && path.startsWith('handlers/') ? place(path) : path
    for (const [file, source] of this.#code) {
      if (
        file.startsWith('handlers/') ||
        !targetsOf(file, source).some((one) => moved(one) !== one)
      )
        continue
      if (file.endsWith(FORM_EXTENSION)) continue
      writes.set(file, movedText(file, writes.get(file) ?? source, moved, file))
    }
  }

  /** Each page and content file that names a form follows it. */
  #pages(plan: FormsPlan, done: readonly Written[], block: string | undefined) {
    const { writes } = plan
    const byFile = new Map(done.map((one) => [one.was, one]))
    for (const [file, source] of this.#code) {
      if (file.startsWith('handlers/') || file.endsWith(FORM_EXTENSION)) continue
      const against = this.#elementOf(file, source)
      const converted = against ? byFile.get(against) : undefined
      if (converted && block) {
        writes.set(file, elementText(file, source, converted.form, converted.was, block))
        continue
      }
      if (!file.startsWith(COMPONENTS) || writes.has(file)) continue
      let text = source
      for (const { names, target } of importsIn(file, source)) {
        const one = target ? byFile.get(target) : undefined
        const name = names[0]
        if (one && name) text = withoutUnread(drawnDirectly(file, text, name.as, one))
      }
      if (plan.left.length === 0) text = withoutSubmission(text)
      if (text !== source) writes.set(file, text)
    }
  }
}

const STORED = { string: 'string', strings: 'string[]', number: 'number', boolean: 'boolean' }

/** A form's type with each extension's field saying what it holds: `extensionField<number>(…)`. */
const withKinds = (printed: string, form: SchemaForm): string =>
  allFormFields(form).reduce((text, field) => {
    const offered = offeredFor(field)
    return offered
      ? text.replaceAll(
          `extensionField('${offered.name}'`,
          `extensionField<${STORED[offered.stores]}>('${offered.name}'`,
        )
      : text
  }, printed)

/** A page that drew a form's definition draws the form: `<ContactUs />`. */
function drawnDirectly(
  file: string,
  source: string,
  name: string,
  { form, was, formFile }: Written,
): string {
  const tag = tagOf(form.alias)
  let out = source
  const tags: FormTag[] = formTags(source).filter((one) => one.attributes.get('form') === name)
  for (const one of tags.reverse()) {
    const key = one.attributes.get('key')
    out = `${out.slice(0, one.start)}<${tag}${key ? ` key={${key}}` : ''} />${out.slice(one.end)}`
  }
  const now = specifierTo(file, formFile)
  out = out.replace(
    /^[ \t]*import\s+(?:type\s+)?\{[^}]*\}\s*from\s*(['"])([^'"\n]+)\1;?[ \t]*$/gm,
    (all, _quote, from: string) =>
      reached(file, from) === was ? `import { ${tag} } from ${quoted(now)}` : all,
  )
  if (formTags(out).length > 0) return out
  // Nothing draws a picked form there any more.
  return out.replace(
    /^(import\s*\{)([^}]*)(\}\s*from\s*['"]@crombolo\/crombolo['"];?[ \t]*)\n/m,
    (_all, opening: string, names: string, closing: string) => {
      const rest = names
        .split(',')
        .map((one) => one.trim())
        .filter((one) => one && one !== 'Form')
      return rest.length === 0 ? '' : `${opening} ${rest.join(', ')} ${closing}\n`
    },
  )
}

/** A Library form's content file, written against the site's own element type. */
function elementText(
  file: string,
  source: string,
  form: SchemaForm,
  was: string,
  block: string,
): string {
  const now = specifierTo(file, `${COMPONENTS}content-types/${block}.type.ts`)
  const renamed: ReadonlyArray<[string, string]> = [
    ['submitLabel', 'button'],
    ['messageOnSubmit', 'thanks'],
    ['redirectTo', 'goTo'],
  ]
  let out = source.replace(
    /^[ \t]*import\s+(?:type\s+)?\{[^}]*\}\s*from\s*(['"])([^'"\n]+)\1;?[ \t]*$/gm,
    (all, _quote, from: string) =>
      reached(file, from) === was ? `import { ${block} } from ${quoted(now)}` : all,
  )
  out = out.replace(/\belement\(\s*[\w$]+/, `element(${block}`)
  for (const [before, after] of renamed)
    out = out.replace(new RegExp(`^([ \\t]*|[^\\n]*[{,]\\s*)${before}(\\s*:)`, 'm'), `$1${after}$2`)
  const picked = `form: ${quoted(form.alias)}`
  if (/\bvalues\s*:\s*\{\s*\}/.test(out))
    return out.replace(/\bvalues\s*:\s*\{\s*\}/, `values: { ${picked} }`)
  if (/\bvalues\s*:\s*\{\s*\n/.test(out))
    return out.replace(/(\bvalues\s*:\s*\{\s*\n)([ \t]*)/, `$1$2${picked},\n$2`)
  if (/\bvalues\s*:\s*\{/.test(out))
    return out.replace(/\bvalues\s*:\s*\{\s*/, `values: { ${picked}, `)
  return out.replace(/\{\s*/, (all) => `${all}values: { ${picked} }, `)
}

/** What converting a site's forms would write, and what it would leave. */
export const planForms = (
  config: CromboloConfig,
  held: FormsBeforeHeld,
  offers: readonly ExtensionOffer[] = [],
): FormsPlan => new Planner(config, held, offers).plan()

/** Whether a plan is written: something is converted, and nothing stops it. */
export const formsToWrite = (plan: FormsPlan): boolean =>
  plan.stops.length === 0 && (plan.writes.size > 0 || plan.removes.length > 0)

/**
 * Writes the plan: every file or, where one cannot be written, none. Nothing where it has a stop.
 */
export function applyForms(config: CromboloConfig, plan: FormsPlan): boolean {
  if (!formsToWrite(plan)) return false
  const site = config.siteDir
  const was = new Map<string, Buffer | undefined>()
  const remember = (file: string) => {
    const path = join(site, file)
    if (!was.has(file)) was.set(file, existsSync(path) ? readFileSync(path) : undefined)
  }
  try {
    for (const [file, text] of plan.writes) {
      remember(file)
      mkdirSync(dirname(join(site, file)), { recursive: true })
      writeFileSync(join(site, file), text)
    }
    for (const file of plan.removes) {
      remember(file)
      rmSync(join(site, file))
    }
  } catch (error) {
    for (const [file, bytes] of was)
      if (bytes === undefined) rmSync(join(site, file), { force: true })
      else writeFileSync(join(site, file), bytes)
    throw error
  }
  const handlers = join(site, 'handlers')
  if (plan.removes.some((file) => file.startsWith('handlers/'))) removeEmpty(handlers)
  return true
}

/** Takes a folder away where it holds no file but a `.gitkeep`. */
function removeEmpty(dir: string): void {
  if (!existsSync(dir)) return
  for (const entry of readdirSync(dir, { withFileTypes: true }))
    if (entry.isDirectory()) removeEmpty(join(dir, entry.name))
  const left = readdirSync(dir)
  if (left.some((name) => name !== '.gitkeep' && name !== '.DS_Store')) return
  for (const name of left) rmSync(join(dir, name))
  rmdirSync(dir)
}

/** The report, as `upgrade check` returns it; null for a site with nothing to say of its forms. */
export function formsReport(plan: FormsPlan, converted = false) {
  const nothing =
    !hasFormsBefore(plan.found) &&
    plan.classes.length === 0 &&
    plan.library.forms.length === 0 &&
    plan.stops.length === 0
  if (nothing) return null
  return {
    converts: plan.converts,
    left: plan.left,
    stops: plan.stops,
    classes: plan.classes,
    library: plan.library,
    notes: plan.notes,
    converted: converted ? plan.converts.map(({ form }) => form) : [],
  }
}
