/**
 * Story 770: every module under `components/middleware/` is run as middleware now, so a site that
 * kept other code there is told what to move before it is upgraded.
 */
import { loadMiddleware } from '@crombolo/render'
import type { CromboloConfig } from '@crombolo/server'

/** What there would stop the site starting: each names its file and what to do. */
export const middlewareProblems = async (
  config: Pick<CromboloConfig, 'componentsDir'>,
): Promise<string[]> => (await loadMiddleware(config.componentsDir)).problems

export const middlewareLines = (problems: readonly string[]): string[] =>
  problems.length === 0
    ? []
    : [
        'Every module in components/middleware/ is middleware now, and this site will not start until these are settled:',
        ...problems.map((problem) => `  stops    ${problem}`),
      ]
