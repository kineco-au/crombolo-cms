/**
 * Story 923: the definitions and components a command with `--workspace` reads and starts its
 * change from: Main's as they are now with what the workspace changed laid over them, in a
 * temporary folder shaped as the site's.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative } from 'node:path'
import type { Workspace } from '@crombolo/data'
import { bootstrapDatabase, type CromboloConfig, workspaceChangedOverMain } from '@crombolo/server'
import { BaseCommand } from '../base.ts'
import { CliError } from '../errors.ts'
import { type DefinitionsThere, definitionsThere, type ThereFlags } from './definitions-there.ts'
import { gate } from './gate.ts'
import { refuseApprovalGone } from './gone-flags.ts'
import { workspaceHere, workspaceUnopened } from './in-workspace.ts'
import { cwd, siteConfig } from './site.ts'
import { loadTypes } from './types.ts'
import {
  WORKSPACE_VARIABLE,
  type WorkspaceFlagValues,
  workspaceGiven,
  workspaceNamed,
} from './workspace-name.ts'

/** A site's settings; where its files are a workspace's, `main` is the site itself and `workspace` the one. */
export interface TypesConfig extends CromboloConfig {
  main?: CromboloConfig
  workspace?: Workspace
  /** The hosted site whose definitions these are, laid out to be read; a change goes there alone. */
  there?: DefinitionsThere
}

const FOLDERS = ['schemaDir', 'componentsDir', 'stylesheetsDir', 'scriptsDir'] as const

/** The folder each area of a workspace's files is in. */
const AREAS: Record<string, (typeof FOLDERS)[number]> = {
  schema: 'schemaDir',
  components: 'componentsDir',
  stylesheets: 'stylesheetsDir',
  scripts: 'scriptsDir',
}

/** Where a file of the workspace's is in the site. */
export function inMain(config: TypesConfig, file: string): string {
  const { main } = config
  if (!main) return file
  for (const dir of FOLDERS) {
    const inside = relative(config[dir], file)
    if (!inside.startsWith('..') && !isAbsolute(inside)) return join(main[dir], inside)
  }
  return file
}

function laidOut(main: CromboloConfig, changed: ReadonlyMap<string, string | null>) {
  const root = mkdtempSync(join(tmpdir(), 'crombolo-types-'))
  try {
    // Definitions name each other by relative paths, between the two folders as within them.
    const placed = (dir: string) => {
      const inside = relative(main.siteDir, dir)
      return join(root, inside.startsWith('..') || isAbsolute(inside) ? basename(dir) : inside)
    }
    const config: TypesConfig = {
      ...main,
      schemaDir: placed(main.schemaDir),
      componentsDir: placed(main.componentsDir),
      stylesheetsDir: placed(main.stylesheetsDir),
      scriptsDir: placed(main.scriptsDir),
      main,
    }
    for (const dir of FOLDERS)
      if (existsSync(main[dir])) cpSync(main[dir], config[dir], { recursive: true })
    for (const [key, text] of changed) {
      const [area = '', ...path] = key.split('/')
      const dir = AREAS[area]
      if (!dir) continue
      const file = join(config[dir], ...path)
      if (text === null) rmSync(file, { force: true })
      else {
        mkdirSync(dirname(file), { recursive: true })
        writeFileSync(file, text)
      }
    }
    return { root, config }
  } catch (error) {
    rmSync(root, { recursive: true, force: true })
    throw error
  }
}

const MEMBER_TYPES_ALONE = (site: string) =>
  new CliError('usage', 'Only a member type is changed with --profile. Nothing was changed.', {
    hint: `Any other type goes to ${site} in a workspace, with \`crombolo workspace push\`, or with --to after its files here.`,
  })

/** Where a change to a type goes. */
interface TypePlaceFlags extends WorkspaceFlagValues, ThereFlags {
  'no-apply'?: boolean
  to?: string
  'without-approval'?: boolean
}

/** A command that names a type, which with `--workspace` may be one only that workspace has. */
export abstract class TypesCommand extends BaseCommand {
  #root: string | undefined

  /**
   * The site as the workspace has its types. One a change is still to open has Main's; `reading`
   * refuses one that isn't open.
   */
  protected async typesIn(
    named: string | undefined,
    options: { reading?: boolean } = {},
  ): Promise<TypesConfig> {
    const main = await siteConfig()
    if (named === undefined) return main
    // A command that reads only the folder asks nobody to sign in; a workspace is its members' own.
    if ((this.constructor as typeof BaseCommand).access === 'none')
      await gate(this, [cwd()], 'site')
    const { db } = await bootstrapDatabase(main)
    try {
      const workspace: Workspace | undefined = options.reading
        ? await workspaceHere(db, main, named, { reading: true })
        : (await workspaceUnopened(db, main, named)).workspace
      if (!workspace) return main
      const made = laidOut(main, await workspaceChangedOverMain(db, main, workspace))
      this.#root = made.root
      return { ...made.config, workspace }
    } finally {
      await db.close()
    }
  }

  /** The site a `--profile` names, with its member types; undefined where the command acts here. */
  protected async typesThere(flags: TypePlaceFlags): Promise<TypesConfig | undefined> {
    const there = await definitionsThere(flags, 'member-type')
    this.#root = there?.root
    return there?.config
  }

  /** The same for a change, which a workspace takes unless it is a member type's or goes `--to` a site. */
  protected async typesFor(flags: TypePlaceFlags, member: boolean): Promise<TypesConfig> {
    const there = await this.typesThere(flags)
    if (there) {
      if (!member) throw MEMBER_TYPES_ALONE(flags.profile as string)
      return there
    }
    const given = workspaceGiven(flags)
    if (flags.to !== undefined) {
      if (given.workspace !== undefined)
        throw new CliError(
          'usage',
          `--to changes ${flags.to} at once, and takes no workspace. Nothing was changed.`,
          given.fromEnvironment ? { hint: `Take ${WORKSPACE_VARIABLE} away to use it.` } : {},
        )
    } else if (flags['no-apply']) {
      if (given.workspace !== undefined && !given.fromEnvironment)
        throw new CliError(
          'usage',
          "--no-apply changes the site's folder alone, and takes no workspace. Nothing was changed.",
        )
    } else if (member) {
      // No workspace holds a member type: one named by the flag is refused as the change is made.
      if (!given.fromEnvironment) flags.workspace = given.workspace
    } else {
      if (flags['without-approval']) refuseApprovalGone(given.workspace)
      const command = this.id ?? ''
      const named = workspaceNamed(flags, { reading: false, command, argv: this.argv })
      this.workIn(named)
      flags.workspace = named.workspace
    }
    return this.typesIn(flags.workspace)
  }

  /** `typesFor`, for a command that names the type it changes. */
  protected async typesNaming(
    flags: TypePlaceFlags & { kind?: string },
    alias: string,
  ): Promise<TypesConfig> {
    if (flags.kind !== undefined) return this.typesFor(flags, flags.kind === 'member')
    if (flags.profile !== undefined) return this.typesFor(flags, true)
    const { set } = loadTypes(await siteConfig())
    const has = (types: ReadonlyArray<{ alias: string }> | undefined) =>
      types?.some((type) => type.alias.toLowerCase() === alias.toLowerCase()) === true
    const member =
      has(set.memberTypes) && !has(set.contentTypes) && !has(set.mediaTypes) && !has(set.dataTypes)
    return this.typesFor(flags, member)
  }

  protected override async finally(error: Error | undefined): Promise<void> {
    if (this.#root) rmSync(this.#root, { recursive: true, force: true })
    await super.finally(error)
  }
}
