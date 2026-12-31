/** The site the CLI runs in: the current directory and its `crombolo.config.ts`. */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { CromboloConfig } from '@crombolo/server'
import { CliError } from '../errors.ts'
import { useSettingsOf } from './site-env.ts'

export const cwd = (): string => process.cwd()

/** `partlyRestored`: asked by one of the few that work beside a restore, or after one cut short. */
export interface SiteConfigOptions {
  partlyRestored?: boolean
}

export const siteConfig = (options?: SiteConfigOptions): Promise<CromboloConfig> =>
  siteConfigAt(cwd(), options)

/**
 * The config of the site in `dir`, as a command run there reads it. The server is loaded only
 * here: a command that never asks, such as `restart`, must not hold it (story 814). Refused where
 * the site is only partly restored: what is read may be of two sites, and what is written is lost
 * once the restore is run again (story 1230). The site's own settings are in force from here on.
 */
export const siteConfigAt = async (
  dir: string,
  { partlyRestored = false }: SiteConfigOptions = {},
): Promise<CromboloConfig> => {
  useSettingsOf(dir)
  const config = await (await import('@crombolo/server')).loadSiteConfig(dir)
  if (!partlyRestored) await refusePartlyRestored(config)
  return config
}

const asked = new Map<string, Promise<string | undefined>>()

/** Asked once for each command, as on Postgres it opens a connection. */
export const askAgainOfRestores = (): void => asked.clear()

/** The restore this site is in, or was left in the middle of, and what to run. */
export function restoreSays(config: CromboloConfig): Promise<string | undefined> {
  const site = `${config.backupsDir}\n${config.sqliteFile}`
  const known = asked.get(site)
  if (known) return known
  const says = import('@crombolo/server').then(
    ({ restoreCutShort, restoreCutShortSaid, restoreInTheWay }) =>
      restoreInTheWay(config).catch(() => {
        // No database to ask, which many commands go without: the note beside the backups is left.
        const note = restoreCutShort(config)
        return note && restoreCutShortSaid(note)
      }),
  )
  asked.set(site, says)
  return says
}

export async function refusePartlyRestored(config: CromboloConfig): Promise<void> {
  const says = await restoreSays(config)
  if (says) throw new CliError('refused', says)
}

export const hasSite = (): boolean => existsSync(join(cwd(), 'crombolo.config.ts'))

/** Where a command says things: its result on stdout, everything else on stderr. */
export interface Io {
  /** A line of the result, for people; nothing in JSON mode, where the result is returned. */
  say(line?: string): void
  /** Progress and narration, on stderr in every mode. */
  progress(line: string): void
  /** A problem that does not stop the command, on stderr. */
  warning(line: string): void
}
