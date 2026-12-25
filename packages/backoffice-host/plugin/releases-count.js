/**
 * The count on the Releases tab (story 791): what can't be published, or was not at its time, of
 * what the person may act on. The Inbox's count reads it with its own.
 */
import { releasesApi } from './releases-client.js'

export const RELEASES_SECTION = 'Crombolo.Section.Releases'

/** Raised on the window when a release, or what is scheduled, changed here or elsewhere. */
export const RELEASES_CHANGED = 'crombolo:releases-changed'

export const RELEASES_EVENT = 'Crombolo:Releases'

/** Undefined when it cannot be read. */
export const readStuck = () =>
  releasesApi.stuck().then(
    (body) => body.total,
    () => undefined,
  )
