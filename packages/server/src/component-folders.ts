import type { FileSystemPort } from '@crombolo/api-management'

/** A new file in the components, at a path whose folders are made where there are none. */
export async function createWithFolders(
  components: FileSystemPort,
  path: string,
  content: string,
  by?: string,
) {
  const segments = path.split('/').filter(Boolean)
  const name = segments.pop() as string
  for (let depth = 1; depth <= segments.length; depth++) {
    const folder = `/${segments.slice(0, depth).join('/')}`
    if (await components.entry(folder)) continue
    const parent = depth === 1 ? null : `/${segments.slice(0, depth - 1).join('/')}`
    const made = await components.createFolder(parent, segments[depth - 1] as string)
    if (!made.ok && made.status !== 'AlreadyExists') break
  }
  return components.create(`/${segments.join('/')}`, name, content, by)
}
