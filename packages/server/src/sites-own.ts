/** What belongs to the whole site, which a site file never replaces (story 1222). Pure. */

import { basename, dirname, join } from 'node:path/posix'
import {
  type DefinitionSyntax,
  DefinitionSyntaxError,
  parseDefinition,
  type ValueNode,
  WORKFLOWS_DIR,
} from '@crombolo/schema'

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

/** Something kept here that uses a definition the file lacks. */
export interface NeededHere {
  /** Its kind, in the back office's words. */
  kind?: string
  /** The name people know it by. */
  name: string
  needs: { kind?: string; name?: string; path: string }
}

const KIND_SAID: Readonly<Record<string, string>> = {
  pageType: 'page type',
  blockType: 'block type',
  composition: 'composition',
  formType: 'form',
  dataType: 'data type',
  mediaType: 'media type',
  memberType: 'member type',
  userGroup: 'user group',
  workflow: 'workflow',
}

function syntaxOf(text: string): DefinitionSyntax | undefined {
  try {
    return parseDefinition(text)
  } catch (error) {
    if (error instanceof DefinitionSyntaxError) return undefined
    throw error
  }
}

const saidName = (syntax: DefinitionSyntax | undefined): string | undefined => {
  const value = syntax?.argument.entries.find((entry) => entry.key === 'name')?.value
  return value?.kind === 'string' && value.value.trim() ? value.value : undefined
}

/** The name a definition's file gives it; undefined where it gives none or doesn't read. */
export const definitionName = (text: string): string | undefined => saidName(syntaxOf(text))

const saidKind = (syntax: DefinitionSyntax | undefined) => {
  const kind = syntax && KIND_SAID[syntax.helper]
  return kind ? { kind } : {}
}

const namesIn = (node: ValueNode): string[] =>
  node.kind === 'name'
    ? [node.name]
    : node.kind === 'array'
      ? node.items.flatMap(namesIn)
      : node.kind === 'object'
        ? node.entries.flatMap((entry) => namesIn(entry.value))
        : []

/**
 * What the definitions `kept` here, by path, use that a replace would not leave: `stays` says which
 * paths it would, and `textHere` has the site's own text of one.
 */
export function neededHere(
  kept: ReadonlyMap<string, string>,
  stays: (path: string) => boolean,
  textHere: (path: string) => string | undefined,
): NeededHere[] {
  return [...kept]
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([path, text]) => {
      const syntax = syntaxOf(text)
      if (!syntax) return []
      const used = new Set(namesIn(syntax.argument))
      const lacking = syntax.imports
        .filter(({ from, names }) => from.startsWith('.') && names.some((n) => used.has(n.name)))
        .map(({ from }) => join(dirname(path), from))
        .filter((needed) => /^(schema|components)\//.test(needed) && !stays(needed))
      return [...new Set(lacking)].map((needed) => {
        const lacked = syntaxOf(textHere(needed) ?? '')
        const name = saidName(lacked)
        return {
          ...saidKind(syntax),
          name: saidName(syntax) ?? nameOf(path),
          needs: { ...saidKind(lacked), ...(name ? { name } : {}), path: needed },
        }
      })
    })
}

/** Why a replace is refused for them, a line each where they are several. */
export function neededSaid(needed: readonly NeededHere[], refused: boolean): string[] {
  const named = (name: string, kind?: string) => (kind ? `the ${kind} "${name}"` : `"${name}"`)
  const lines = needed.map(({ kind, name, needs }) => {
    const used = needs.name ? `${named(needs.name, needs.kind)} (${needs.path})` : needs.path
    const uses = `${named(name, kind)} here uses ${used}, which the file doesn't have.`
    return uses.charAt(0).toUpperCase() + uses.slice(1)
  })
  const after = refused ? ' Nothing was changed.' : ''
  return lines.length === 0
    ? []
    : lines.length === 1
      ? [`${lines[0]} Change it first, or add that to the file.${after}`]
      : [...lines, `Change these first, or add what they use to the file.${after}`]
}
