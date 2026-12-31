/** What belongs to the whole site, which a site file never replaces (story 1222). Pure. */

import { basename } from 'node:path/posix'
import { WORKFLOWS_DIR } from '@crombolo/schema'

const FOLDERS = [
  ['schema/member-types/', 'member-type'],
  ['schema/user-groups/', 'user-group'],
  [`components/${WORKFLOWS_DIR}/`, 'workflow'],
] as const

/** One of them that the file has otherwise than the site, which is left as it is here. */
export interface LeftHere {
  kind: (typeof FOLDERS)[number][1]
  /** Its alias, as its file is named. */
  name: string
  how: 'differs' | 'only-here' | 'only-in-file'
}

/** What kind of the whole site's a file's path is of, whatever its folder's casing (story 657). */
export const sitesOwnKind = (path: string): LeftHere['kind'] | undefined =>
  FOLDERS.find(([folder]) => path.toLowerCase().startsWith(folder))?.[1]

const nameOf = (path: string) => basename(path).replace(/(\.type)?\.tsx?$/, '')

/** Those of the site and of the file that aren't the same, by kind and name. */
export function leftHere(
  here: ReadonlyMap<string, string>,
  file: ReadonlyMap<string, string>,
): LeftHere[] {
  const said = (text: string) => text.replaceAll('\r\n', '\n').trim()
  return [...new Set([...here.keys(), ...file.keys()])]
    .flatMap((path): LeftHere[] => {
      const kind = sitesOwnKind(path)
      const [mine, theirs] = [here.get(path), file.get(path)]
      if (!kind || (mine !== undefined && theirs !== undefined && said(mine) === said(theirs)))
        return []
      const how =
        mine === undefined ? 'only-in-file' : theirs === undefined ? 'only-here' : 'differs'
      return [{ kind, name: nameOf(path), how }]
    })
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name))
}
