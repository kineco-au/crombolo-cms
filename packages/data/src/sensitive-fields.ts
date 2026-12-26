/**
 * Who may change a member type's sensitive fields (story 854): only the Sensitive data group,
 * whichever way the change comes. docs/permissions.md, "Sensitive fields of a member type".
 */
import { hasAccessToSensitiveData, type PropertyTypeModel } from '@crombolo/core'
import { mainWriter } from './main-checkpoint.ts'

/** A member type's sensitive field that whoever asks may not change or take away. */
export class SensitiveFieldKept extends Error {
  constructor(
    readonly field: string,
    readonly type: string,
  ) {
    super(
      `Only the Sensitive data group can change or remove “${field}”, a sensitive field of ${type}.`,
    )
    this.name = 'SensitiveFieldKept'
  }
}

/** Whether whoever is asked of this write is outside the Sensitive data group; false for the site's own code. */
export function keepsSensitiveFields(): boolean {
  const writer = mainWriter()
  if (writer?.keepsSensitiveFields) return true
  const asked = writer?.asked
  if (!asked || asked === 'operator' || typeof asked !== 'object') return false
  const { groups } = asked as { groups?: ReadonlyArray<{ alias: string }> }
  return !hasAccessToSensitiveData(groups ?? [])
}

/** What a field is and does; where it sits on the page is anyone's to change. */
const meaning = (p: PropertyTypeModel) =>
  JSON.stringify([
    p.alias,
    p.name,
    p.description || null,
    p.dataTypeKey.toLowerCase(),
    p.variesByCulture,
    p.variesBySegment,
    p.mandatory,
    p.mandatoryMessage || null,
    p.regEx || null,
    p.regExMessage || null,
    p.memberCanView === true,
    p.memberCanEdit === true,
    p.isSensitive === true,
  ])

/** Whether `next` is a sensitive field as it was; what it leaves unsaid, a save leaves alone. Pure. */
export const sameSensitiveField = (
  held: PropertyTypeModel,
  next: PropertyTypeModel | undefined,
): boolean =>
  next !== undefined &&
  meaning(held) === meaning(next) &&
  (next.searchable === undefined || next.searchable === (held.searchable !== false)) &&
  (next.siteSearch === undefined || next.siteSearch === (held.siteSearch ?? 'normal'))
