/**
 * Story 713: `components/actions/` as the components' file API writes it: a module or folder
 * takes only a name its actions can be posted to at, and the folder is made with the first.
 * Story 722: a workspace's copy holds its modules to the same names, read from its own list.
 * Stories 767, 770: and `components/routes/` and `components/middleware/`, whose modules are
 * named as actions' are.
 */
import type { FileResult, FileSystemPort } from '@crombolo/api-management/domain'
import { ACTIONS_DIR } from '@crombolo/common'
import { isActionName } from '@crombolo/render'
import {
  ACTION_NAME_SAID,
  actionPathProblem,
  actionPathProblemAmong,
  type ModuleFolder,
} from '../action-modules.ts'

/** A path under the folder, `''` for the folder itself, or undefined for one elsewhere. */
function insideOf(top: ModuleFolder, path: string | null): string | undefined {
  const plain = (path ?? '').replace(/^\/+|\/+$/g, '')
  if (plain === top) return ''
  return plain.startsWith(`${top}/`) ? plain.slice(top.length + 1) : undefined
}

export function actionFilePort(
  port: FileSystemPort,
  componentsDir: string,
  top: ModuleFolder = ACTIONS_DIR,
): FileSystemPort {
  const madeFirst = async (inside: string, run: () => Promise<FileResult>) => {
    const result = await run()
    if (inside !== '' || result.ok || result.status !== 'ParentNotFound') return result
    const made = await port.createFolder(null, top)
    return made.ok ? run() : result
  }
  const joined = (folder: string, name: string) => (folder ? `${folder}/${name}` : name).trim()
  return {
    ...port,
    async create(parentPath, name, content, by) {
      const folder = insideOf(top, parentPath)
      const run = () => port.create(parentPath, name, content, by)
      if (folder === undefined) return run()
      const problem = actionPathProblem(componentsDir, joined(folder, name.trim()), undefined, top)
      return problem ? { ok: false, ...problem } : madeFirst(folder, run)
    },
    async rename(path, name, by) {
      const from = insideOf(top, path)
      if (from) {
        const parts = from.split('/')
        const but = parts.pop()
        const to = joined(parts.join('/'), name.trim())
        const problem = actionPathProblem(componentsDir, to, but, top)
        if (problem) return { ok: false, ...problem }
      }
      return port.rename(path, name, by)
    },
    async createFolder(parentPath, name) {
      const folder = insideOf(top, parentPath)
      const run = () => port.createFolder(parentPath, name)
      if (folder === undefined) return run()
      return isActionName(name.trim())
        ? madeFirst(folder, run)
        : { ok: false, status: 'InvalidName', detail: ACTION_NAME_SAID }
    },
  }
}

/** A workspace's components with its action modules held to the names Main's are (story 722). */
export function workspaceActionFilePort(
  port: FileSystemPort,
  top: ModuleFolder = ACTIONS_DIR,
): FileSystemPort {
  const problemAt = async (folder: string, name: string, but?: string) => {
    const parent = `/${[top, folder].filter(Boolean).join('/')}`
    const names = ((await port.children(parent)) ?? [])
      .filter((e) => !e.isFolder)
      .map((e) => e.name)
    return actionPathProblemAmong(names, folder ? `${folder}/${name}` : name, but, top)
  }
  return {
    ...port,
    async create(parentPath, name, content, by) {
      const folder = insideOf(top, parentPath)
      if (folder !== undefined) {
        const problem = await problemAt(folder, name.trim())
        if (problem) return { ok: false, ...problem }
      }
      return port.create(parentPath, name, content, by)
    },
    async rename(path, name, by) {
      const from = insideOf(top, path)
      if (from) {
        const parts = from.split('/')
        const but = parts.pop()
        const problem = await problemAt(parts.join('/'), name.trim(), but)
        if (problem) return { ok: false, ...problem }
      }
      return port.rename(path, name, by)
    },
  }
}
