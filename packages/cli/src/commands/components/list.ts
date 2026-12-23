import { join, sep } from 'node:path'
import {
  ACTIONS_DIR,
  type ActionModule,
  actionModules,
  actionUseNamer,
  type CromboloConfig,
  interceptedWords,
  listComponents,
  NOTHING_WORDS,
  RULE_WORDS,
} from '@crombolo/server'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { declaredTypes, typeTemplates } from '../../support/components.ts'
import { here } from '../../support/describe.ts'
import { siteConfig } from '../../support/site.ts'

interface Item {
  alias: string
  path: string
  kind: 'template' | 'component' | 'action'
  declaredBy: string[]
  actions: string[]
  decisions?: Array<{ id: string; on: string }>
}

export default class ComponentsList extends BaseCommand {
  static override summary = 'what is in components/, and which type declares each'
  static override examples = [
    '<%= config.bin %> components list',
    '<%= config.bin %> components list --actions',
  ]
  static override flags = {
    actions: Flags.boolean({
      summary: 'each server action: what uses it, and what it has intercepted off the live site',
    }),
  }
  static override access = 'none' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    // One item of `items`, as clispec reads a collection.
    outputFields: [
      { name: 'alias', type: 'string' },
      { name: 'path', type: 'string' },
      { name: 'kind', type: 'string', enum: ['template', 'component', 'action'] },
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
    const config = await siteConfig()
    if (flags.actions) return { items: this.#actions(config) }
    const templates = typeTemplates(config)
    const actionsDir = join(config.componentsDir, ACTIONS_DIR)
    const found = listComponents(config.componentsDir).filter(
      (component) => !component.path.startsWith(`${actionsDir}${sep}`),
    )
    const modules = actionModules(config.componentsDir).modules
    if (found.length + modules.length === 0) this.say(`Nothing in ${here(config.componentsDir)}.`)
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
    return { items }
  }

  /** Story 728: each action, as the back office's Actions lists them. */
  #actions(config: CromboloConfig) {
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
    const rows = [
      ['ACTION', 'USED BY', 'INTERCEPTED', 'RULE'],
      ...items.map((item) => [
        item.actions.join(),
        item.usedBy.join(', '),
        item.intercepted.join(', ') || NOTHING_WORDS,
        item.rule ? RULE_WORDS[item.rule] : '',
      ]),
    ]
    const widths = [0, 1, 2].map((n) => Math.max(...rows.map((row) => row[n]?.length ?? 0)) + 3)
    for (const row of rows)
      this.say(
        row
          .map((cell, n) => cell.padEnd(widths[n] ?? 0))
          .join('')
          .trimEnd(),
      )
    return items
  }
}
