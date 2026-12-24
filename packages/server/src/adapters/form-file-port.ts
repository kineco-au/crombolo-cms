/** Story 780: the components with no form saved, made or renamed to a name no form may have. */
import type { FileResult, FileSystemPort } from '@crombolo/api-management/domain'
import { formNameTakenSays, takenNameOf } from '@crombolo/core'

const plain = (path: string | null) => (path ?? '').replace(/^\/+|\/+$/g, '')

function refusal(path: string, source: string): (FileResult & { ok: false }) | undefined {
  // By its path under `components/`, so another folder called `forms` is none of this.
  const alias = path.startsWith('forms/') ? takenNameOf(path, source) : undefined
  return alias === undefined
    ? undefined
    : {
        ok: false,
        status: 'InvalidName',
        detail: `${formNameTakenSays(alias)} Choose another name.`,
      }
}

export function formFilePort(port: FileSystemPort): FileSystemPort {
  return {
    ...port,
    async create(parentPath, name, content, by) {
      const path = [plain(parentPath), name.trim()].filter(Boolean).join('/')
      return refusal(path, content) ?? port.create(parentPath, name, content, by)
    },
    async update(path, content, by) {
      return refusal(plain(path), content) ?? port.update(path, content, by)
    },
    async rename(path, name, by) {
      const to = [...plain(path).split('/').slice(0, -1), name.trim()].join('/')
      const file = to.startsWith('forms/') ? await port.read(path) : undefined
      return (file && refusal(to, file.content)) ?? port.rename(path, name, by)
    },
  }
}
