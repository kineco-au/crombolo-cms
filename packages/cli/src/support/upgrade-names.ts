/**
 * Story 663: the area and permission names from before it that a site still gives, in its
 * group files and its extensions. They are read as the names that replaced them until 1.0;
 * `--fix` rewrites the group files, and an extension is named for its author to change. What
 * story 854 took away is named and dropped from the group files alike.
 * docs/permissions.md, "Names from before 0.105".
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { relative, sep } from 'node:path'
import { discoverExtensions, renamedSectionsIn } from '@crombolo/backoffice-host'
import {
  currentArea,
  currentVerb,
  DROPPED_AREAS,
  droppedArea,
  FormPermissions,
  RENAMED_AREAS,
  RENAMED_NAMES_GO_IN,
  renamedTo,
  SECTION_ALIASES,
} from '@crombolo/core'
import { droppedInUserGroup, type LoadedSchema, renamedInUserGroup } from '@crombolo/schema'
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
  /** What it gives that no longer is, each with why (story 854). */
  dropped: string[]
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

/** A list's items without those `drop` names, each kept item's space around it as it was. */
function withoutItems(items: string, drop: (name: string) => boolean): string {
  const parts = items.split(',')
  const dropped = (part: string) => {
    const name = /(['"`])([^'"`\n]+)\1/.exec(part)?.[2]
    return name !== undefined && drop(name)
  }
  const kept = parts.filter((part) => !dropped(part))
  if (kept.length === parts.length) return items
  const [first = ''] = parts
  const last = parts.at(-1) ?? ''
  if (kept[0] !== undefined && dropped(first))
    kept[0] = `${/^\s*/.exec(first)?.[0] ?? ''}${kept[0].trimStart()}`
  const end = dropped(last) ? (/\s*$/.exec(last)?.[0] ?? '') : ''
  return `${kept.join(',')}${end}`
}

/**
 * A group file's text with each name from before, in its sections and permissions, as it is
 * now, and without the areas story 854 took away; without reviewing entries too, when `review`
 * says the group holds it without their sensitive answers.
 */
export function groupFileAsNow(text: string, review = false): string {
  return text.replace(LISTS, (_whole, key: string, open: string, given: string) => {
    const items = withoutItems(given, (name) =>
      key === 'sections'
        ? droppedArea(name) !== undefined
        : review && currentVerb(name) === FormPermissions.EntriesManage,
    )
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
    const { areas, review } = droppedInUserGroup(group)
    const dropped = [
      ...areas.map(({ was, area }) => droppedSays(was, area)),
      ...(review ? [REVIEW_SAYS] : []),
    ]
    if (names.length + dropped.length === 0) continue
    const file = loaded.files.get(`user-group:${group.alias}`)
    plan.groupFiles.push({
      where: file ? posix(relative(config.siteDir, file)) : group.alias,
      names,
      dropped,
    })
    if (!file || !existsSync(file)) continue
    const text = readFileSync(file, 'utf8')
    const next = groupFileAsNow(text, review)
    if (next !== text) plan.writes.set(file, next)
  }
  const byWhere = new Map<string, RenamedName[]>()
  const add = (where: string, was: string, now: string) => {
    const names = byWhere.get(where) ?? []
    if (!names.some((name) => name.was === was)) names.push({ was, now })
    byWhere.set(where, names)
  }
  // Story 854: what was for Types and forms is for Code; the Inbox keeps its section's alias.
  for (const extension of discoverExtensions(config.siteDir))
    for (const was of renamedSectionsIn(extension.manifest))
      add(
        extension.packageName,
        was,
        droppedArea(was) === 'types' ? SECTION_ALIASES.code : currentArea(was),
      )
  for (const bundle of config.bundles ?? []) {
    const dropped = droppedArea(bundle.section)
    if (dropped)
      add(bundle.id, bundle.section, dropped === 'types' ? 'code' : 'whoever finds the Inbox')
    else if (Object.hasOwn(RENAMED_AREAS, bundle.section))
      add(bundle.id, bundle.section, currentArea(bundle.section))
  }
  plan.extensions = [...byWhere].map(([where, names]) => ({ where, names, dropped: [] }))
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

const droppedSays = (was: string, area: keyof typeof DROPPED_AREAS) =>
  `${was} is left out, as ${DROPPED_AREAS[area]} is no longer a section`

const REVIEW_SAYS = 'form-entries:manage is left out, as it needs form-entries:sensitive too'

const said = ({ names, dropped }: RenamedIn) =>
  [...names.map((name) => `${name.was} is ${name.now} now`), ...dropped].join('; ')

/** The plan as the command prints it, a line each. */
export function renamedNamesLines(plan: RenamedNamesPlan, written?: readonly string[]): string[] {
  const lines: string[] = []
  if (written) for (const file of written) lines.push(`  renamed  ${file}`)
  else for (const file of plan.groupFiles) lines.push(`  names    ${file.where}: ${said(file)}`)
  for (const extension of plan.extensions)
    lines.push(`  names    the extension ${extension.where}: ${said(extension)}`)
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
