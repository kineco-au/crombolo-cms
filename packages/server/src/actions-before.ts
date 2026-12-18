/**
 * Story 646: server actions where sites kept them before 1.0, in `actions/` beside
 * `components/`, listed in the config and imported as `#actions/…`. A site still so is
 * refused at start, and `crombolo upgrade check --fix` moves it. docs/packaging-and-upgrades.md.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import type { CromboloConfig } from './config.ts'

/** The folder actions were kept in, beside `components/`. */
export const ACTIONS_BEFORE_DIR = 'actions'

/** The subpath import sites mapped to it. */
export const ACTIONS_BEFORE_IMPORT = '#actions/'

/** What of the old place a site still has. */
export interface ActionsBefore {
  /** Each file in `actions/`, relative to the site, with `/`. */
  modules: string[]
  /** The config lists `actions`. */
  config: boolean
  /** `package.json` maps `#actions/*`. */
  packageImport: boolean
}

const posix = (path: string) => path.split(sep).join('/')

/** Every file below a folder, relative to `root`, in order. */
export function filesBelow(dir: string, root: string): string[] {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return []
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...filesBelow(path, root))
    else if (entry.isFile()) out.push(posix(relative(root, path)))
  }
  return out.sort()
}

/** Whether a site's `package.json` maps `#actions/…`. */
export function mapsActionsImport(siteDir: string): boolean {
  const file = join(siteDir, 'package.json')
  if (!existsSync(file)) return false
  try {
    const imports = (JSON.parse(readFileSync(file, 'utf8')) as { imports?: unknown }).imports
    return (
      typeof imports === 'object' &&
      imports !== null &&
      Object.keys(imports).some((key) => key.startsWith(ACTIONS_BEFORE_IMPORT))
    )
  } catch {
    return false
  }
}

/** What of the old place for actions a site still has. */
export function actionsBefore(
  config: Pick<CromboloConfig, 'siteDir'> & { actions?: unknown },
): ActionsBefore {
  return {
    modules: filesBelow(join(config.siteDir, ACTIONS_BEFORE_DIR), config.siteDir),
    config: (config as { actions?: unknown }).actions !== undefined,
    packageImport: mapsActionsImport(config.siteDir),
  }
}

/** Whether anything of the old place is left. */
export const hasActionsBefore = (found: ActionsBefore): boolean =>
  found.modules.length > 0 || found.config || found.packageImport

/** What is left, in a few words each. */
export function actionsBeforeParts(found: ActionsBefore): string[] {
  return [
    ...(found.modules.length > 0 ? [`${found.modules.length} file(s) in actions/`] : []),
    ...(found.config ? ['actions listed in crombolo.config.ts'] : []),
    ...(found.packageImport ? ['#actions/* in package.json'] : []),
  ]
}

/** A site starting with actions in the old place. */
export class ActionsBeforeError extends Error {
  constructor(readonly found: ActionsBefore) {
    super(
      `Server actions are kept in components/actions/ now, and this site still has ${actionsBeforeParts(found).join(', ')}. Run \`crombolo upgrade check --fix\` to move them.`,
    )
    this.name = 'ActionsBeforeError'
  }
}

/** Refuses a site still keeping actions in the old place. */
export function refuseActionsBefore(
  config: Pick<CromboloConfig, 'siteDir'> & { actions?: unknown },
): void {
  const found = actionsBefore(config)
  if (hasActionsBefore(found)) throw new ActionsBeforeError(found)
}
