/**
 * Story 663: the area and permission names from before it that a site still gives, in its
 * group files and its extensions. They are read as the names that replaced them until 1.0;
 * `--fix` rewrites the group files, and an extension is named for its author to change.
 * docs/permissions.md, "Names from before 0.105".
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { relative, sep } from 'node:path'
import { discoverExtensions, renamedSectionsIn } from '@crombolo/backoffice-host'
import { currentArea, RENAMED_AREAS, RENAMED_NAMES_GO_IN, renamedTo } from '@crombolo/core'
import { type LoadedSchema, renamedInUserGroup } from '@crombolo/schema'
import type { CromboloConfig } from '@crombolo/server'

export interface RenamedName {
  was: string
  now: string
}

/** A group file, or an extension, with the names from before that it gives. */
export interface RenamedIn {
  /** The file, relative to the site, or the extension's package. */
  where: string
  names: RenamedName[]
}

export interface RenamedNamesPlan {
  groupFiles: RenamedIn[]
  extensions: RenamedIn[]
  /** Each group file rewritten, by its path on disk. */
  writes: Map<string, string>
}

const posix = (path: string) => path.split(sep).join('/')

const LISTS = /\b(sections|permissions)(\s*[:=]\s*\[)([^\]]*)\]/g
const QUOTED = /(['"`])([^'"`\n]+)\1/g

/** A group file's text with each name from before, in its sections and permissions, as it is now. */
export function groupFileAsNow(text: string): string {
  return text.replace(LISTS, (_whole, key: string, open: string, items: string) => {
    const next = items.replace(QUOTED, (quoted, quote: string, name: string) => {
      const now = renamedTo(name)
      return now === undefined ? quoted : `${quote}${now}${quote}`
    })
    return `${key}${open}${next}]`
  })
}

/** What the site still names as before, and what `--fix` would write. */
export function planRenamedNames(config: CromboloConfig, loaded: LoadedSchema): RenamedNamesPlan {
  const plan: RenamedNamesPlan = { groupFiles: [], extensions: [], writes: new Map() }
  for (const group of loaded.set.userGroups ?? []) {
    const names = renamedInUserGroup(group)
    if (names.length === 0) continue
    const file = loaded.files.get(`user-group:${group.alias}`)
    plan.groupFiles.push({
      where: file ? posix(relative(config.siteDir, file)) : group.alias,
      names,
    })
    if (!file || !existsSync(file)) continue
    const text = readFileSync(file, 'utf8')
    const next = groupFileAsNow(text)
    if (next !== text) plan.writes.set(file, next)
  }
  const byWhere = new Map<string, RenamedName[]>()
  const add = (where: string, was: string, now: string) => {
    const names = byWhere.get(where) ?? []
    if (!names.some((name) => name.was === was)) names.push({ was, now })
    byWhere.set(where, names)
  }
  for (const extension of discoverExtensions(config.siteDir))
    for (const was of renamedSectionsIn(extension.manifest))
      add(extension.packageName, was, currentArea(was))
  for (const bundle of config.bundles ?? [])
    if (Object.hasOwn(RENAMED_AREAS, bundle.section))
      add(bundle.id, bundle.section, currentArea(bundle.section))
  plan.extensions = [...byWhere].map(([where, names]) => ({ where, names }))
  return plan
}

/** Writes each group file with today's names; the files written, relative to the site. */
export function applyRenamedNames(config: CromboloConfig, plan: RenamedNamesPlan): string[] {
  const written: string[] = []
  for (const [file, text] of plan.writes) {
    writeFileSync(file, text)
    written.push(posix(relative(config.siteDir, file)))
  }
  return written
}

const said = (names: readonly RenamedName[]) =>
  names.map((name) => `${name.was} is ${name.now} now`).join('; ')

/** The plan as the command prints it, a line each. */
export function renamedNamesLines(plan: RenamedNamesPlan, written?: readonly string[]): string[] {
  const lines: string[] = []
  if (written) for (const file of written) lines.push(`  renamed  ${file}`)
  else
    for (const file of plan.groupFiles) lines.push(`  names    ${file.where}: ${said(file.names)}`)
  for (const extension of plan.extensions)
    lines.push(`  names    the extension ${extension.where}: ${said(extension.names)}`)
  if (lines.length === 0) return lines
  const todo = [
    !written && plan.groupFiles.length > 0
      ? '`crombolo upgrade check --fix` rewrites the group files.'
      : undefined,
    plan.extensions.length > 0 ? "An extension is its author's to change." : undefined,
  ].filter(Boolean)
  lines.push(
    `The names from before are read until ${RENAMED_NAMES_GO_IN}, and refused from then on.${todo.length > 0 ? ` ${todo.join(' ')}` : ''}`,
  )
  return lines
}

/** The plan as `--json` gives it. */
export const renamedNamesReport = (plan: RenamedNamesPlan, written: readonly string[] = []) => ({
  groupFiles: plan.groupFiles,
  extensions: plan.extensions,
  written: [...written],
})
