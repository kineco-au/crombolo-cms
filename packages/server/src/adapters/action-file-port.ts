/**
 * Story 713: `components/actions/` as the components' file API writes it: a module or folder
 * takes only a name its actions can be posted to at, and the folder is made with the first.
 */
import type { FileResult, FileSystemPort } from '@crombolo/api-management/domain'
import { ACTIONS_DIR } from '@crombolo/common'
import { isActionName } from '@crombolo/render'
import { ACTION_NAME_SAID, actionPathProblem } from '../action-modules.ts'

/** A path under `actions/`, `''` for the folder itself, or undefined for one elsewhere. */
function insideActions(path: string | null): string | undefined {
  const plain = (path ?? '').replace(/^\/+|\/+$/g, '')
  if (plain === ACTIONS_DIR) return ''
  return plain.startsWith(`${ACTIONS_DIR}/`) ? plain.slice(ACTIONS_DIR.length + 1) : undefined
}

export function actionFilePort(port: FileSystemPort, componentsDir: string): FileSystemPort {
  const madeFirst = async (inside: string, run: () => Promise<FileResult>) => {
    const result = await run()
    if (inside !== '' || result.ok || result.status !== 'ParentNotFound') return result
    const made = await port.createFolder(null, ACTIONS_DIR)
    return made.ok ? run() : result
  }
  const joined = (folder: string, name: string) => (folder ? `${folder}/${name}` : name).trim()
  return {
    ...port,
    async create(parentPath, name, content, by) {
      const folder = insideActions(parentPath)
      const run = () => port.create(parentPath, name, content, by)
      if (folder === undefined) return run()
      const problem = actionPathProblem(componentsDir, joined(folder, name.trim()))
      return problem ? { ok: false, ...problem } : madeFirst(folder, run)
    },
    async rename(path, name, by) {
      const from = insideActions(path)
      if (from) {
        const parts = from.split('/')
        const but = parts.pop()
        const to = joined(parts.join('/'), name.trim())
        const problem = actionPathProblem(componentsDir, to, but)
        if (problem) return { ok: false, ...problem }
      }
      return port.rename(path, name, by)
    },
    async createFolder(parentPath, name) {
      const folder = insideActions(parentPath)
      const run = () => port.createFolder(parentPath, name)
      if (folder === undefined) return run()
      return isActionName(name.trim())
        ? madeFirst(folder, run)
        : { ok: false, status: 'InvalidName', detail: ACTION_NAME_SAID }
    },
  }
}
