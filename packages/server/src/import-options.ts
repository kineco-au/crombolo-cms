/** What an import sent to this site asks for, in `Crombolo-Options` (docs/remote-protocol.md). */
import { isResolution } from '@crombolo/transfer'

export type ImportOptions = { asked: Record<string, unknown> } | { refused: string }

/** What an option's value has to be: tried, and as it is said. */
interface Kind {
  is: (value: unknown) => boolean
  says: string
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isAnswer = (value: unknown): boolean => typeof value === 'string' && isResolution(value)

const YES_NO: Kind = { is: (value) => typeof value === 'boolean', says: 'true or false' }
const TEXT: Kind = { is: (value) => typeof value === 'string', says: 'text' }
const ANSWERS: Kind = {
  is: (value) =>
    isRecord(value) &&
    Object.values(value).every((one) => isRecord(one) && Object.values(one).every(isAnswer)),
  says: 'answers by item, each take-bundle, keep-local or skip',
}

/**
 * The options a bundle is applied with, but `deleteFiles` and `keepEdits`, which its route refuses
 * in codes of their own.
 */
export const BUNDLE_OPTIONS: Readonly<Record<string, Kind>> = {
  dryRun: YES_NO,
  publish: YES_NO,
  replaceFiles: YES_NO,
  allowDowngrade: YES_NO,
  skipWorkflows: YES_NO,
  editable: YES_NO,
  aside: YES_NO,
  new: YES_NO,
  deploys: YES_NO,
  workspace: TEXT,
  label: TEXT,
  resolutions: ANSWERS,
  resolveAll: { is: isAnswer, says: 'take-bundle, keep-local or skip' },
}

/** The options a users file is imported with. */
export const USERS_OPTIONS: Readonly<Record<string, Kind>> = {
  dryRun: YES_NO,
  update: YES_NO,
  resolutions: ANSWERS,
  resolveAll: {
    is: (value) => value === 'take-bundle' || value === 'skip',
    says: 'take-bundle or skip',
  },
}

export const MEMBERS_OPTIONS: Readonly<Record<string, Kind>> = {
  ...USERS_OPTIONS,
  sendReset: YES_NO,
}

/**
 * The options as sent, none where there is no header; `refused` says why they can't be read, or
 * which of the `known` ones is of the wrong kind. One that isn't known is left as it is.
 */
export function importOptions(
  header: string | null,
  known: Readonly<Record<string, Kind>>,
): ImportOptions {
  if (header === null) return { asked: {} }
  let asked: unknown
  try {
    asked = JSON.parse(header)
  } catch {
    return { refused: 'Crombolo-Options is not JSON' }
  }
  if (!isRecord(asked)) return { refused: 'Crombolo-Options is not a JSON object' }
  for (const [name, kind] of Object.entries(known))
    if (asked[name] !== undefined && !kind.is(asked[name]))
      return { refused: `Crombolo-Options: ${name} is not ${kind.says}` }
  return { asked }
}
