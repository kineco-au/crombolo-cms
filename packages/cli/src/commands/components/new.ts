import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { TEMPORARY_ORDER_TEMPLATE_ALIAS } from '@crombolo/core'
import {
  blockScaffold,
  CONTENT_TYPES_DIR,
  definedBeside,
  sharedFormScaffold,
  templateAliasFor,
  viewScaffold,
} from '@crombolo/schema'
import {
  ACTIONS_DIR,
  actionPathProblem,
  actionScaffold,
  componentFileFor,
  componentScaffold,
  EMAIL_FOLDER,
  emailScaffold,
  isSafeAlias,
  listsComponents,
  MIDDLEWARE_DIR,
  MIDDLEWARE_STAGES,
  type MiddlewareStage,
  middlewareScaffold,
  ROUTES_DIR,
  routeScaffold,
  templatesIn,
  temporaryOrderScaffold,
} from '@crombolo/server'
import { Args, Flags } from '@oclif/core'
import { here } from '../../support/describe.ts'
import { type KindFlags, kindFlags, writeFileWhere } from '../../support/kinds.ts'
import { loadTypes } from '../../support/types.ts'
import { inMain, TypesCommand, type TypesConfig } from '../../support/workspace-types.ts'

/** A file as it is told of: where it is in the site, not in a workspace's copy. */
const shown = (config: TypesConfig, file: string) => here(inMain(config, file))

export default class ComponentsNew extends TypesCommand {
  static override summary = 'components/<alias>.tsx; the alias may carry folders'
  static override examples = [
    '<%= config.bin %> components new pages/article',
    '<%= config.bin %> components new --block quote',
    '<%= config.bin %> components new forms/default',
    '<%= config.bin %> components new --folder shared/my-records',
    '<%= config.bin %> components new actions/newsletter',
    '<%= config.bin %> components new routes/records',
    '<%= config.bin %> components new middleware/oldShop --stage request',
    '<%= config.bin %> components new commerceCart/temporaryOrder',
  ]
  static override args = {
    alias: Args.string({ description: "the component's alias" }),
  }
  static override flags = {
    block: Flags.string({
      summary: "an element type's block component: components/content-types/<alias>.tsx",
      helpValue: '<element alias>',
    }),
    folder: Flags.boolean({
      summary: "components/<alias>/page.tsx, so the page's own parts can sit beside it",
    }),
    stage: Flags.string({
      summary: 'a middleware’s stage: before the page is found, once it is, or once it may be seen',
      options: [...MIDDLEWARE_STAGES],
      helpValue: '<stage>',
    }),
    ...kindFlags,
  }
  static override access = 'site' as const
  static override section = 'code' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'created', type: 'string' },
      { name: 'template', type: 'boolean' },
      { name: 'email', type: 'boolean' },
      { name: 'block', type: 'boolean' },
      { name: 'form', type: 'boolean' },
      { name: 'action', type: 'boolean' },
      { name: 'route', type: 'boolean' },
      { name: 'middleware', type: 'boolean' },
    ],
    errors: ['usage', 'conflict', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ComponentsNew)
    const config = await this.typesIn(flags.workspace)
    if (flags.stage !== undefined && !args.alias?.startsWith(`${MIDDLEWARE_DIR}/`))
      this.fail('usage', `--stage is for a middleware: ${MIDDLEWARE_DIR}/<name>.`)
    if (flags.block !== undefined) return this.#block(flags.block, args.alias, config, flags)
    if (!args.alias) this.fail('usage', 'Name the component, or pass --block <element alias>.')
    // Story 738: the temporary order's template, a shop's alone, goes beside the Cart's.
    const order =
      Boolean(config.commerce) && `/${args.alias}`.endsWith(`/${TEMPORARY_ORDER_TEMPLATE_ALIAS}`)
    const alias =
      order && args.alias === TEMPORARY_ORDER_TEMPLATE_ALIAS
        ? `${CONTENT_TYPES_DIR}/${args.alias}`
        : args.alias
    if (!isSafeAlias(args.alias))
      this.fail(
        'usage',
        `"${args.alias}" is not a path inside ${shown(config, config.componentsDir)}.`,
      )
    if (alias.startsWith(`${ACTIONS_DIR}/`)) return this.#action(alias, config, flags)
    if (alias.startsWith(`${ROUTES_DIR}/`)) return this.#route(alias, config, flags)
    if (alias.startsWith(`${MIDDLEWARE_DIR}/`)) return this.#middleware(alias, config, flags)
    const existing = componentFileFor(config.componentsDir, alias)
    if (existsSync(existing)) this.fail('conflict', `${shown(config, existing)} already exists.`)
    if (order && alias.startsWith(`${CONTENT_TYPES_DIR}/`)) return this.#order(alias, config, flags)
    if (alias.startsWith('forms/')) return this.#form(alias, config, flags)
    // A page type's own name makes its template, in its place (story 498); so does
    // its path. It gets the page scaffold, which takes PageProps; a file in emails/
    // the e-mail one; anything else the plain one.
    const loaded = existsSync(config.schemaDir) ? loadTypes(config) : undefined
    const pages = (loaded?.set.contentTypes ?? []).filter((candidate) => !candidate.isElement)
    const named = pages.find((candidate) => candidate.alias === alias)
    const placed = named && loaded ? templateAliasFor(loaded, named) : alias
    const type =
      named ??
      pages.find(
        (candidate) =>
          alias.startsWith(`${CONTENT_TYPES_DIR}/`) && alias.split('/').at(-1) === candidate.alias,
      )
    if (type && flags.folder)
      this.fail('usage', "A page type's template is one file of its name, not a folder.")
    const present = type ? templatesIn(config.componentsDir, 'type').get(type.alias) : undefined
    if (present)
      this.fail(
        'conflict',
        `${shown(config, join(config.componentsDir, `${present}.tsx`))} already exists.`,
      )
    const file = componentFileFor(config.componentsDir, placed, { folder: flags.folder })
    if (existsSync(file)) this.fail('conflict', `${shown(config, file)} already exists.`)
    const email = !type && args.alias.startsWith(EMAIL_FOLDER)
    if (!type && !email)
      this.say(
        `  note     "${args.alias}" draws no page type: a page type's template is the file of its name under ${CONTENT_TYPES_DIR}/`,
      )
    await writeFileWhere(
      this,
      config,
      file,
      type
        ? viewScaffold(type, { beside: loaded ? definedBeside(loaded, type) : false })
        : email
          ? emailScaffold(args.alias)
          : componentScaffold(args.alias),
      flags,
    )
    this.say(`  created  ${shown(config, file)}`)
    return {
      created: shown(config, file),
      template: Boolean(type),
      email,
      block: false,
      form: false,
      action: false,
      route: false,
      middleware: false,
    }
  }

  /** The template of the order a checkout off the live site makes (story 738). */
  async #order(alias: string, config: TypesConfig, flags: KindFlags & { folder?: boolean }) {
    if (flags.folder)
      this.fail('usage', "The temporary order's template is one file of its name, not a folder.")
    const present = templatesIn(config.componentsDir, 'type').get(TEMPORARY_ORDER_TEMPLATE_ALIAS)
    if (present)
      this.fail(
        'conflict',
        `${shown(config, join(config.componentsDir, `${present}.tsx`))} already exists.`,
      )
    const file = componentFileFor(config.componentsDir, alias)
    await writeFileWhere(this, config, file, temporaryOrderScaffold(), flags)
    this.say(`  created  ${shown(config, file)}`)
    return {
      created: shown(config, file),
      template: true,
      email: false,
      block: false,
      form: false,
      action: false,
      route: false,
      middleware: false,
    }
  }

  /** A server action's module (story 713): `components/actions/<name>.ts`; story 722: or a workspace's. */
  async #action(alias: string, config: TypesConfig, flags: KindFlags & { folder?: boolean }) {
    if (flags.folder) this.fail('usage', 'An action is one file, not a folder.')
    const problem = actionPathProblem(
      config.componentsDir,
      `${alias.slice(ACTIONS_DIR.length + 1)}.ts`,
    )
    if (problem)
      this.fail(problem.status === 'AlreadyExists' ? 'conflict' : 'usage', problem.detail)
    const file = join(config.componentsDir, `${alias}.ts`)
    await writeFileWhere(this, config, file, actionScaffold(), flags)
    this.say(`  created  ${shown(config, file)}`)
    return {
      created: shown(config, file),
      template: false,
      email: false,
      block: false,
      form: false,
      action: true,
      route: false,
      middleware: false,
    }
  }

  /** A route's module (story 767): `components/routes/<name>.ts`, answering at `/api/<name>`. */
  async #route(alias: string, config: TypesConfig, flags: KindFlags & { folder?: boolean }) {
    if (flags.folder) this.fail('usage', 'A route module is one file, not a folder.')
    const name = alias.slice(ROUTES_DIR.length + 1)
    const problem = actionPathProblem(config.componentsDir, `${name}.ts`, undefined, ROUTES_DIR)
    if (problem)
      this.fail(problem.status === 'AlreadyExists' ? 'conflict' : 'usage', problem.detail)
    const file = join(config.componentsDir, `${alias}.ts`)
    await writeFileWhere(this, config, file, routeScaffold(name), flags)
    this.say(`  created  ${shown(config, file)}`)
    return {
      created: shown(config, file),
      template: false,
      email: false,
      block: false,
      form: false,
      action: false,
      route: true,
      middleware: false,
    }
  }

  /** A middleware's module (story 770): `components/middleware/<name>.ts`, in the stage given. */
  async #middleware(
    alias: string,
    config: TypesConfig,
    flags: KindFlags & { folder?: boolean; stage?: string },
  ) {
    if (flags.folder) this.fail('usage', 'A middleware module is one file, not a folder.')
    const name = alias.slice(MIDDLEWARE_DIR.length + 1)
    const problem = actionPathProblem(config.componentsDir, `${name}.ts`, undefined, MIDDLEWARE_DIR)
    if (problem)
      this.fail(problem.status === 'AlreadyExists' ? 'conflict' : 'usage', problem.detail)
    const file = join(config.componentsDir, `${alias}.ts`)
    const stage = (flags.stage ?? 'request') as MiddlewareStage
    await writeFileWhere(this, config, file, middlewareScaffold(name, stage), flags)
    this.say(`  created  ${shown(config, file)}`)
    if (!listsComponents(config.middleware, stage))
      this.say(
        `  note     it is not run until crombolo.config.ts lists componentMiddleware() in middleware.${stage}`,
      )
    return {
      created: shown(config, file),
      template: false,
      email: false,
      block: false,
      form: false,
      action: false,
      route: false,
      middleware: true,
    }
  }

  /** A block type's template, beside its definition, for an element type that exists (stories 184, 520). */
  async #block(alias: string, extra: string | undefined, config: TypesConfig, flags: KindFlags) {
    if (extra) this.fail('usage', 'Give either a component alias or --block, not both.')
    const loaded = loadTypes(config)
    const type = loaded.set.contentTypes.find((candidate) => candidate.alias === alias)
    if (!type) this.fail('usage', `There is no element type "${alias}".`)
    if (!type.isElement) this.fail('usage', `"${alias}" is a page type, not an element type.`)
    const present = templatesIn(config.componentsDir, 'type').get(alias)
    if (present)
      this.fail(
        'conflict',
        `${shown(config, join(config.componentsDir, `${present}.tsx`))} already exists.`,
      )
    const file = componentFileFor(config.componentsDir, templateAliasFor(loaded, type))
    if (existsSync(file)) this.fail('conflict', `${shown(config, file)} already exists.`)
    await writeFileWhere(
      this,
      config,
      file,
      blockScaffold(type, { beside: definedBeside(loaded, type) }),
      flags,
    )
    this.say(`  created  ${shown(config, file)}`)
    return {
      created: shown(config, file),
      template: false,
      email: false,
      block: true,
      form: false,
      action: false,
      route: false,
      middleware: false,
    }
  }

  /** `forms/default.tsx`, the markup of every form without its own; a form itself is over a type. */
  async #form(alias: string, config: TypesConfig, flags: KindFlags) {
    const name = alias.split('/').at(-1) as string
    const present = templatesIn(config.componentsDir, 'form').get(name)
    if (present)
      this.fail(
        'conflict',
        `${shown(config, join(config.componentsDir, `${present}.tsx`))} already exists.`,
      )
    const file = componentFileFor(config.componentsDir, alias)
    if (name !== 'default')
      this.fail(
        'usage',
        `A form is over a type: \`crombolo forms new ${name} --type <type>\` makes one.`,
      )
    await writeFileWhere(this, config, file, sharedFormScaffold(), flags)
    this.say(`  created  ${shown(config, file)}`)
    return {
      created: shown(config, file),
      template: false,
      email: false,
      block: false,
      form: true,
      action: false,
      route: false,
      middleware: false,
    }
  }
}
