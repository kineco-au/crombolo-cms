/**
 * Story 645: `GET <plugin>/api/actions`, the site's action modules for the components tree,
 * an action module's screen and a template's: each module with its actions, the templates
 * and components that use each, and whether they may be changed here. Always Main's: a
 * workspace holds no copy of an action. The text itself is read and saved through the
 * components' file API, as a shared component's is.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { ACTIONS_DIR } from '@crombolo/common'
import { ContentTypeRepository, type Db } from '@crombolo/data'
import { templatesIn } from '@crombolo/render'
import { actionModules } from './action-modules.ts'

/** Main's text of one action module, by its path under `actions/`; undefined for none. */
export function actionModuleText(componentsDir: string, path: string): string | undefined {
  const root = resolve(componentsDir, ACTIONS_DIR)
  const file = resolve(root, ...path.split('/'))
  if (!file.startsWith(`${root}${sep}`) || !/\.(ts|tsx|js|jsx)$/.test(file)) return undefined
  if (!existsSync(file) || !statSync(file).isFile()) return undefined
  return readFileSync(file, 'utf8')
}

/** Why actions cannot be changed here: the code is locked, the person lacks Code, or a workspace is chosen. */
export type ActionsReadOnly = 'locked' | 'code' | 'workspace'

/** A use of an action, named for the person: a template by its type, a component by its file. */
export interface ActionUseShown {
  path: string
  shown: string
  name: string
  kind: 'template' | 'component'
  typeKey?: string
}

export async function readActions(options: {
  db: Db
  componentsDir: string
  /** Whether the person may change code here: Code, and the code not locked. */
  readOnlyBecause: ActionsReadOnly | null
}) {
  const { modules, folders } = actionModules(options.componentsDir)
  const byPath = new Map<string, string>()
  for (const [alias, path] of templatesIn(options.componentsDir, 'type'))
    byPath.set(`${path}.tsx`, alias)
  const types = new Map(
    (await new ContentTypeRepository(options.db).all()).map((type) => [type.alias, type]),
  )
  const named = (use: { path: string; shown: string }): ActionUseShown => {
    const type = types.get(byPath.get(use.path) ?? '')
    if (type) return { ...use, name: type.name, kind: 'template', typeKey: type.key }
    const file = use.path.split('/').pop() as string
    return { ...use, name: file.replace(/\.(tsx|ts|jsx|js)$/, ''), kind: 'component' }
  }
  return {
    modules: modules.map((module) => ({
      ...module,
      actions: module.actions.map((action) => ({
        ...action,
        usedBy: action.usedBy.map(named),
      })),
    })),
    folders,
    editable: options.readOnlyBecause === null,
    readOnlyBecause: options.readOnlyBecause,
  }
}
