/**
 * Folder holds the other built-in media types (story 180). Every command and
 * boot opens the database through `installDatabase`, which links Folder here
 * unless a schema file defines Folder and so says itself what it allows. A sync
 * links any type it adds in its own transaction (`syncSchema`).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { type Db, ensureSystemMediaTypes } from '@crombolo/data'
import { DEFINITION_EXTENSION, MEDIA_TYPES_DIR, saidOfText } from '@crombolo/schema'

/** Whether a file under `components/media-types/`, at any depth, defines Folder. */
export function folderDefinedInFiles(componentsDir: string): boolean {
  const dir = join(componentsDir, MEDIA_TYPES_DIR)
  if (!existsSync(dir)) return false
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith(DEFINITION_EXTENSION))
    .some((name) => {
      try {
        const path = `components/${MEDIA_TYPES_DIR}/${relative(dir, join(dir, name)).split(sep).join('/')}`
        const said = saidOfText(path, readFileSync(join(dir, name), 'utf8'))
        return said?.what === 'type' && said.value.alias.toLowerCase() === 'folder'
      } catch {
        return false
      }
    })
}

export async function linkMediaFolders(db: Db, componentsDir: string): Promise<void> {
  await ensureSystemMediaTypes(db, { linkFolderChildren: !folderDefinedInFiles(componentsDir) })
}
