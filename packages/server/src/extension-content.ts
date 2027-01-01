/** What is said of an extension's content once an install has tried to apply it. */
import { CommandError, type ContentImportResult } from './bundle-install.ts'
import { extensionLeftOutSaid } from './extension-left-out.ts'
import type { ContentOutcome } from './marketplace.ts'

/** `then` is what to do where it was refused. Story 1372: what was left out of it is named. */
export function extensionContentOutcome(
  result: ContentImportResult | CommandError,
  then?: string,
): ContentOutcome {
  if (result instanceof CommandError)
    return { applied: false, message: `Its content was not applied: ${result.message}` }
  const leftOut = extensionLeftOutSaid(result.extensionLeftOut)
  const said = (...lines: (string | undefined)[]) => ({
    message: lines.filter(Boolean).join(' '),
    ...(leftOut ? { leftOut } : {}),
  })
  if (result.runId)
    return { applied: true, runId: result.runId, ...said('Its content was applied.', leftOut) }
  const reasons = [...result.problems, ...result.check.outstanding.map(({ message }) => message)]
    .join('; ')
    .replace(/\.$/, '')
  return {
    applied: false,
    ...said(`Its content was not applied: ${reasons || 'the check refused it'}.`, then, leftOut),
  }
}
