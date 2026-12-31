import { join, sep } from 'node:path'
import {
  ACTIONS_DIR,
  type ActionModule,
  actionModules,
  actionUseNamer,
  interceptedWords,
  listComponents,
  loadMiddleware,
  MIDDLEWARE_DIR,
  middlewareModulePaths,
  middlewareOffline,
  NOTHING_WORDS,
  ROUTES_DIR,
  RULE_WORDS,
  routeModulePaths,
  routesOffline,
  siteRoutesNow,
} from '@crombolo/server'
import { Flags } from '@oclif/core'
import { declaredTypes, typeTemplates } from '../../support/components.ts'
import { here as shown } from '../../support/describe.ts'
import { workspaceFlag } from '../../support/in-workspace.ts'
import { inMain, TypesCommand, type TypesConfig } from '../../support/workspace-types.ts'

interface Item {
  alias: string
  path: string
  kind: 'template' | 'component' | 'action' | 'route' | 'middleware'
  declaredBy: string[]
  actions: string[]
  routes?: string[]
  middleware?: string[]
  decisions?: Array<{ id: string; on: string }>
}

export default class ComponentsList extends TypesCommand {
  static override summary = 'what is in components/, and which type declares each'
  static override examples = [
    '<%= config.bin %> components list',
    '<%= config.bin %> components list --actions',
    '<%= config.bin %> components list --routes',
    '<%= config.bin %> components list --middleware',
  ]
  static override flags = {
    actions: Flags.boolean({
      summary: 'each server action: what uses it, and what it has intercepted off the live site',
    }),
    routes: Flags.boolean({
      summary: 'every address the site answers: its own routes, and its extensions’',
      exclusive: ['actions'],
    }),
    middleware: Flags.boolean({
      summary: 'every middleware in the order it runs: the site’s files’, and the config’s',
      exclusive: ['actions', 'routes'],
    }),
    workspace: workspaceFlag,
  }
  static override access = 'none' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    // One item of `items`, as clispec reads a collection.
    outputFields: [
      { name: 'alias', type: 'string' },
      { name: 'path', type: 'string' },
      {
        name: 'kind',
        type: 'string',
        enum: ['template', 'component', 'action', 'route', 'middleware'],
      },
      { name: 'declaredBy', type: 'array', items: { type: 'string' } },
      // Story 645: an action module's actions by id, each an endpoint anyone can post to.
      { name: 'actions', type: 'array', items: { type: 'string' } },
      {
        name: 'decisions',
        type: 'array',
        items: { type: 'object' },
        description:
          'what an action module runs once an entry is decided, which has no address: its id, and on, approved or rejected',
      },
      {
        name: 'routes',
        type: 'array',
        items: { type: 'string' },
        description: "a route module's addresses; with --routes, one item an address",
      },
      {
        name: 'methods',
        type: 'array',
        items: { type: 'string' },
        description: 'with --routes, the methods it answers',
      },
      {
        name: 'callers',
        type: 'string',
        description: 'with --routes, who may call it: Anyone, Members, or the member groups',
      },
      {
        name: 'off',
        type: 'array',
        items: { type: 'string' },
        description: 'with --routes, each protection it turns off, in words',
      },
      {
        name: 'from',
        type: 'string',
        description:
          'with --routes or --middleware, the module it is in, or the extension or config it comes from',
      },
      {
        name: 'hides',
        type: 'array',
        items: { type: 'object' },
        description:
          "with --routes, the published pages it answers in place of, read from the site's database when there is one",
      },
      {
        name: 'middleware',
        type: 'array',
        items: { type: 'string' },
        description:
          "a middleware module's names; with --middleware, one item a middleware, in the order they run",
      },
      {
        name: 'stage',
        type: 'string',
        enum: ['request', 'route', 'page'],
        description: 'with --middleware, the stage it runs in',
      },
      {
        name: 'matcher',
        type: 'array',
        items: { type: 'string' },
        description: 'with --middleware, the paths it runs for; empty for every page',
      },
      {
        name: 'order',
        type: 'number',
        nullable: true,
        description: 'with --middleware, the number its file gives it; null for none',
      },
      {
        name: 'on',
        type: 'boolean',
        description: 'with --middleware, false where it is turned off by itself',
      },
      {
        name: 'notRun',
        type: 'string',
        nullable: true,
        enum: ['stage', 'off', 'all-off', null],
        description:
          'with --middleware, why it is not run: its stage does not list componentMiddleware(), it is turned off, or CROMBOLO_COMPONENT_MIDDLEWARE is off; null where it runs',
      },
      {
        name: 'usedBy',
        type: 'array',
        items: { type: 'string' },
        description: 'with --actions, one item an action: the page types and components using it',
      },
      {
        name: 'intercepted',
        type: 'array',
        items: { type: 'string' },
        description: 'with --actions, what is intercepted off the live site; empty for nothing',
      },
      {
        name: 'rule',
        type: 'string',
        nullable: true,
        enum: ['default', 'own', null],
        description: 'with --actions, whose rule says where; null with nothing intercepted',
      },
    ],
  } as const

  async run() {
    const { flags } = await this.parse(ComponentsList)
    const config = await this.typesIn(flags.workspace, { reading: true })
    const here = (path: string) => shown(inMain(config, path))
    if (flags.actions) return { items: this.#actions(config) }
    if (flags.routes) return { items: await this.#routes(config) }
    if (flags.middleware) return { items: await this.#middleware(config) }
    const templates = typeTemplates(config)
    const actionsDir = join(config.componentsDir, ACTIONS_DIR)
    const routesDir = join(config.componentsDir, ROUTES_DIR)
    const middlewareDir = join(config.componentsDir, MIDDLEWARE_DIR)
    const found = listComponents(config.componentsDir).filter(({ path }) =>
      [actionsDir, routesDir, middlewareDir].every((dir) => !path.startsWith(`${dir}${sep}`)),
    )
    const routeModules = routeModulePaths(config.componentsDir)
    const middlewareModules = middlewareModulePaths(config.componentsDir)
    const modules = actionModules(config.componentsDir).modules
    if (found.length + modules.length + routeModules.length + middlewareModules.length === 0)
      this.say(`Nothing in ${here(config.componentsDir)}.`)
    const items: Item[] = found.map((component) => {
      // A component is a template because a content type names it, not
      // because of where it sits — so the label is read off the schema.
      const draws = templates.get(component.alias)
      const declaredBy = draws ? [draws] : []
      const kind = declaredBy.length > 0 ? ('template' as const) : ('component' as const)
      const note = declaredBy.length > 0 ? `  ← ${declaredBy.join(', ')}` : ''
      this.say(`  ${kind.padEnd(9)} ${here(component.path)}${note}`)
      return {
        alias: component.alias,
        path: here(component.path),
        kind,
        declaredBy,
        actions: [],
      }
    })
    // Story 645: each action module, with its actions: endpoints anyone can post to.
    for (const module of modules) {
      const path = join(actionsDir, ...module.path.split('/'))
      const ids = module.actions.map((a) => a.id)
      const decisions = module.decisions.map(({ id, on }) => ({ id, on }))
      const named = [...ids, ...decisions.map(({ id, on }) => `${id} (once ${on})`)]
      this.say(`  ${'action'.padEnd(9)} ${here(path)}  ${named.join(', ')}`)
      items.push({
        alias: `${ACTIONS_DIR}/${module.path.replace(/\.(tsx|ts|jsx|js)$/, '')}`,
        path: here(path),
        kind: 'action',
        declaredBy: [],
        actions: ids,
        decisions,
      })
    }
    // Story 767: each route module, with the addresses it answers.
    const routes = routeModules.length > 0 ? await siteRoutesNow(config) : []
    for (const module of routeModules) {
      const path = here(join(routesDir, ...module.split('/')))
      const its = routes
        .filter(({ file }) => file === `components/${ROUTES_DIR}/${module}`)
        .map(({ route }) => route.path)
      this.say(`  ${'route'.padEnd(9)} ${path}  ${its.join(', ')}`)
      items.push({
        alias: `${ROUTES_DIR}/${module.replace(/\.(tsx|ts|jsx|js)$/, '')}`,
        path,
        kind: 'route',
        declaredBy: [],
        actions: [],
        routes: its,
      })
    }
    // Story 770: each middleware module, with the names of what is in it.
    const { middleware } =
      middlewareModules.length > 0 ? await loadMiddleware(config.componentsDir) : { middleware: [] }
    for (const module of middlewareModules) {
      const path = here(join(middlewareDir, ...module.split('/')))
      const its = middleware
        .filter(({ file }) => file === `components/${MIDDLEWARE_DIR}/${module}`)
        .map((one) => one.middleware.name)
      this.say(`  middleware ${path}  ${its.join(', ')}`)
      items.push({
        alias: `${MIDDLEWARE_DIR}/${module.replace(/\.(tsx|ts|jsx|js)$/, '')}`,
        path,
        kind: 'middleware',
        declaredBy: [],
        actions: [],
        middleware: its,
      })
    }
    return { items }
  }

  /** Story 770: every middleware in the order it runs, as the back office's Middleware lists them. */
  async #middleware(config: TypesConfig) {
    const here = (path: string) => shown(inMain(config, path))
    const { middleware, problems, allOff, offKnown } = await middlewareOffline(config)
    for (const problem of problems) this.say(`  [error]  ${problem}`)
    if (!offKnown)
      this.say("  [warn]   what is turned off is not known: the site's database cannot be read")
    if (allOff)
      this.say(
        '  [warn]   none in components/middleware/ is run: CROMBOLO_COMPONENT_MIDDLEWARE is off',
      )
    const items = middleware.map((one) => {
      const own = one.from.kind === 'site' ? one.from.module : undefined
      return {
        alias: own ? `${MIDDLEWARE_DIR}/${own.replace(/\.(tsx|ts|jsx|js)$/, '')}` : '',
        path: own ? here(join(config.componentsDir, MIDDLEWARE_DIR, ...own.split('/'))) : '',
        kind: 'middleware' as const,
        declaredBy: [],
        actions: [],
        middleware: [one.name],
        stage: one.stage,
        matcher: one.matcher,
        order: one.order,
        on: one.on,
        notRun: one.notRun,
        from: own ?? 'crombolo.config.ts',
      }
    })
    if (items.length === 0) this.say('This site has no middleware.')
    else
      this.#table([
        ['STAGE', 'MIDDLEWARE', 'RUNS FOR', 'FROM', ''],
        ...items.map((item) => [
          item.stage,
          item.middleware.join(),
          item.matcher.join(', ') || 'Every page',
          item.from,
          [...(item.on ? [] : ['Off']), ...(item.on && item.notRun ? ['Not run'] : [])].join('; '),
        ]),
      ])
    return items
  }

  /** Story 767: every address the site answers, as the back office's Routes lists them. */
  async #routes(config: TypesConfig) {
    const here = (path: string) => shown(inMain(config, path))
    const { routes, problems, unknown } = await routesOffline(config)
    for (const problem of problems) this.say(`  [error]  ${problem}`)
    for (const { name, why } of unknown)
      this.say(`  [warn]   ${name}'s routes are not known: ${why}`)
    const items = routes.map((route) => {
      const own = route.from.kind === 'site' ? route.from.module : undefined
      return {
        alias: own ? `${ROUTES_DIR}/${own.replace(/\.(tsx|ts|jsx|js)$/, '')}` : '',
        path: own ? here(join(config.componentsDir, ROUTES_DIR, ...own.split('/'))) : '',
        kind: 'route' as const,
        declaredBy: [],
        actions: [],
        routes: [route.address],
        methods: route.methods,
        callers: route.callers,
        off: route.off,
        from: own ?? route.from.name,
        hides: route.hides,
      }
    })
    if (items.length === 0) this.say('This site answers at no routes.')
    else
      this.#table([
        ['ADDRESS', 'METHODS', 'WHO MAY CALL IT', 'FROM', ''],
        ...items.map((item) => [
          item.routes.join(),
          item.methods.join(', '),
          item.callers,
          item.from,
          [
            ...(item.hides.length > 0
              ? [
                  `Hides the ${item.hides.length === 1 ? 'page' : 'pages'} ${item.hides.map(({ name }) => name).join(', ')}`,
                ]
              : []),
            ...item.off,
          ].join('; '),
        ]),
      ])
    return items
  }

  #table(rows: string[][]) {
    const widths = (rows[0] ?? []).map(
      (_, n) => Math.max(...rows.map((row) => row[n]?.length ?? 0)) + 3,
    )
    for (const row of rows)
      this.say(
        row
          .map((cell, n) => cell.padEnd(widths[n] ?? 0))
          .join('')
          .trimEnd(),
      )
  }

  /** Story 728: each action, as the back office's Actions lists them. */
  #actions(config: TypesConfig) {
    const here = (path: string) => shown(inMain(config, path))
    const { modules } = actionModules(config.componentsDir)
    const types = new Map(declaredTypes(config).map((type) => [type.alias, type]))
    const named = actionUseNamer(config.componentsDir, types)
    const usedBy = (action: ActionModule['actions'][number]) => [
      ...new Map(action.usedBy.map((use) => [use.path, named(use).name])).values(),
    ]
    const items = modules.flatMap((module) =>
      module.actions.map((action) => ({
        alias: `${ACTIONS_DIR}/${module.path.replace(/\.(tsx|ts|jsx|js)$/, '')}`,
        path: here(join(config.componentsDir, ACTIONS_DIR, ...module.path.split('/'))),
        kind: 'action' as const,
        declaredBy: [],
        actions: [action.id],
        usedBy: usedBy(action),
        intercepted: interceptedWords(action.intercepted),
        rule: action.intercepted.rule,
      })),
    )
    if (items.length === 0) {
      this.say(`Nothing in ${here(join(config.componentsDir, ACTIONS_DIR))}.`)
      return items
    }
    this.#table([
      ['ACTION', 'USED BY', 'INTERCEPTED', 'RULE'],
      ...items.map((item) => [
        item.actions.join(),
        item.usedBy.join(', '),
        item.intercepted.join(', ') || NOTHING_WORDS,
        item.rule ? RULE_WORDS[item.rule] : '',
      ]),
    ])
    return items
  }
}
