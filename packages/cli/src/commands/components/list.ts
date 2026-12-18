import { join, sep } from 'node:path'
import { ACTIONS_DIR, actionModules, listComponents } from '@crombolo/server'
import { BaseCommand } from '../../base.ts'
import { typeTemplates } from '../../support/components.ts'
import { here } from '../../support/describe.ts'
import { siteConfig } from '../../support/site.ts'

interface Item {
  alias: string
  path: string
  kind: 'template' | 'component' | 'action'
  declaredBy: string[]
  actions: string[]
}

export default class ComponentsList extends BaseCommand {
  static override summary = 'what is in components/, and which type declares each'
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
    ],
  } as const

  async run() {
    await this.parse(ComponentsList)
    const config = await siteConfig()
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
      this.say(`  ${'action'.padEnd(9)} ${here(path)}  ${ids.join(', ')}`)
      items.push({
        alias: `${ACTIONS_DIR}/${module.path.replace(/\.(tsx|ts|jsx|js)$/, '')}`,
        path: here(path),
        kind: 'action',
        declaredBy: [],
        actions: ids,
      })
    }
    return { items }
  }
}
