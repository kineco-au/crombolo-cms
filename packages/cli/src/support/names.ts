/**
 * Permissions, sections and webhook events by the names a person types (story
 * 254), turned into what a group or webhook stores; an unknown one is refused
 * with the names allowed.
 */
import { WEBHOOK_EVENTS } from '@crombolo/api-management'
import { RENAMED_EVENTS } from '@crombolo/api-management/domain'
import {
  areaName,
  DROPPED_AREAS,
  droppedArea,
  eventName,
  isExtensionSectionAlias,
  permissionName,
  permissionVerb,
  reviewsAlone,
  SECTION_ALIASES,
} from '@crombolo/core'
import { CliError } from '../errors.ts'
import type { Io } from './site.ts'

/** The stored verbs for permissions given by plain name or verb. */
export function permissionVerbs(given: readonly string[] | undefined): string[] | undefined {
  return given?.map((name) => {
    const found = permissionVerb(name)
    if (found.ok) return found.verb
    throw new CliError('refused', `${found.reason}.`, {
      hint: '`crombolo users groups permissions` lists them, with what each allows.',
    })
  })
}

/**
 * The stored sections for sections given by name, or by an extension's section alias. One that
 * story 854 took away is left out, and said.
 */
export function sectionNames(
  io: Pick<Io, 'warning'>,
  given: readonly string[] | undefined,
): string[] | undefined {
  return given?.flatMap((name) => {
    const dropped = droppedArea(name)
    if (dropped) {
      io.warning(`  "${name}" is left out: ${DROPPED_AREAS[dropped]} is no longer a section.`)
      return []
    }
    const named = areaName(name)
    if (named) return named
    if (isExtensionSectionAlias(name)) return name
    throw new CliError(
      'refused',
      `"${name}" is not a section: one of ${Object.keys(SECTION_ALIASES).join(', ')}.`,
      { hint: '`crombolo users groups sections` says what each opens.' },
    )
  })
}

/** Refuses a group that would review form entries without seeing their sensitive answers (story 854). */
export function refuseLoneReview(group: { alias: string; permissions: readonly string[] }): void {
  if (reviewsAlone(group.permissions, [group]))
    throw new CliError(
      'refused',
      'Nothing was changed: form-entries:manage needs form-entries:sensitive too.',
    )
}

/** Each event with its plain name, as `webhooks events` lists them. */
export const EVENTS = WEBHOOK_EVENTS.map((event) => ({
  name: eventName(event.eventName),
  alias: event.alias,
  says: event.eventName,
  kind: event.eventType,
}))

/** Events by the plain names they had before story 794. */
const EVENTS_BEFORE: Readonly<Record<string, string>> = {
  'workspace-merged': 'workspace-published',
  'merged-without-approval': 'published-without-approval',
}

/** The stored event aliases for events given by plain name or alias. */
export function eventAliases(given: readonly string[] | undefined): string[] | undefined {
  return given?.map((name) => {
    const wanted = name.trim().toLowerCase()
    const found = EVENTS.find((e) => e.name === wanted || e.alias.toLowerCase() === wanted)
    if (found) return found.alias
    const now = EVENTS_BEFORE[wanted] ?? RENAMED_EVENTS[name.trim()]
    if (now) throw new CliError('refused', `"${name}" is now "${now}".`)
    throw new CliError(
      'refused',
      `"${name}" is not an event: one of ${EVENTS.map((e) => e.name).join(', ')}.`,
      { hint: '`crombolo webhooks events` says what raises each.' },
    )
  })
}

/** An event alias's plain name, or the alias when it has none. */
export const eventNameOf = (alias: string): string =>
  EVENTS.find((e) => e.alias === alias)?.name ?? alias

export { permissionName }
