/** The site the CLI runs in: the current directory and its `crombolo.config.ts`. */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { CromboloConfig } from '@crombolo/server'

export const cwd = (): string => process.cwd()

export const siteConfig = (): Promise<CromboloConfig> => siteConfigAt(cwd())

/**
 * The config of the site in `dir`, as a command run there reads it. The server is loaded only
 * here: a command that never asks, such as `restart`, must not hold it (story 814).
 */
export const siteConfigAt = async (dir: string): Promise<CromboloConfig> =>
  (await import('@crombolo/server')).loadSiteConfig(dir)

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
