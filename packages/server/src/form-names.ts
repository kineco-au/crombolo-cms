/**
 * Story 780: a site with a form of a name no form may have is refused at start, and
 * `crombolo upgrade check --fix` renames it. `docs/forms.md`, "Names a form cannot have".
 */
import { join, relative, sep } from 'node:path'
import { CONVERT_FORMS, takenNameAt, takenNameOf } from '@crombolo/core'
import type { Db } from '@crombolo/data'
import { formComponentFiles } from '@crombolo/schema'
import type { CromboloConfig } from './config.ts'
import { formChangesInWorkspaces } from './forms-before.ts'

type Dirs = Pick<CromboloConfig, 'siteDir' | 'componentsDir'>

/** The file of each such form, by its path from the site. */
export const formsMisnamed = ({ siteDir, componentsDir }: Dirs): string[] =>
  [...formComponentFiles(componentsDir)]
    .filter(([path, source]) => takenNameOf(path, source))
    .map(([path]) => relative(siteDir, join(componentsDir, path)).split(sep).join('/'))

export class FormNamesError extends Error {
  constructor(readonly found: readonly string[]) {
    super(
      `A form cannot have a name Crombolo uses itself, and this site has ${found.join(', ')}. Run \`${CONVERT_FORMS}\` to rename it and keep its entries.`,
    )
    this.name = 'FormNamesError'
  }
}

export function refuseFormNames(config: Dirs): void {
  const found = formsMisnamed(config)
  if (found.length > 0) throw new FormNamesError(found)
}

/** Each open workspace that made or changed such a form, which a rename in Main would leave behind. */
export async function formsMisnamedInWorkspaces(
  db: Db,
): Promise<Array<{ workspace: string; files: string[] }>> {
  const tables = await db.query<{ name: string }>(db.dialect.tableNames)
  if (!tables.some(({ name }) => name === 'workspace_file')) return []
  return (await formChangesInWorkspaces(db)).flatMap(({ workspace, files }) => {
    const found = files.filter((file) => takenNameAt(file) !== undefined)
    return found.length > 0 ? [{ workspace, files: found }] : []
  })
}
