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
import { workspaceHere, workspaceUnopened } from './in-workspace.ts'
import { siteConfig } from './site.ts'

/** A site's settings; where its files are a workspace's, `main` is the site itself and `workspace` the one. */
export interface TypesConfig extends CromboloConfig {
  main?: CromboloConfig
  workspace?: Workspace
}

/** Where a file of the workspace's is in the site. */
export function inMain(config: TypesConfig, file: string): string {
  const { main } = config
  if (!main) return file
  for (const dir of ['schemaDir', 'componentsDir'] as const) {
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
      main,
    }
    for (const dir of ['schemaDir', 'componentsDir'] as const)
      if (existsSync(main[dir])) cpSync(main[dir], config[dir], { recursive: true })
    for (const [key, text] of changed) {
      const [area = '', ...path] = key.split('/')
      const file = join(area === 'schema' ? config.schemaDir : config.componentsDir, ...path)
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

  protected override async finally(error: Error | undefined): Promise<void> {
    if (this.#root) rmSync(this.#root, { recursive: true, force: true })
    await super.finally(error)
  }
}
