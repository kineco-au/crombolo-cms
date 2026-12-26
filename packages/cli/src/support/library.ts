/** The Library as the commands name it (story 361), for whoever is at this command line. */
import type { Db } from '@crombolo/data'
import {
  inLibrary as inLibraryFor,
  type LibrarySite,
  libraryHint as libraryHintFor,
  needSection as needSectionOf,
  needLibraryVerb as needVerbOf,
  refersToLibrary as refersTo,
  resolveLibrary as resolveLibraryFor,
  withLibrary as withLibraryAs,
} from '@crombolo/server/content-commands'
import { signedInPerson } from './acting.ts'
import { askedHere } from './asked.ts'

export { isLibraryTop, libraryPath } from '@crombolo/server/content-commands'

export const inLibrary = (db: Db, ref: string) => inLibraryFor(db, signedInPerson(), ref)
export const libraryHint = (db: Db, ref: string) => libraryHintFor(db, signedInPerson(), ref)
export const resolveLibrary = (db: Db, ref: string) => resolveLibraryFor(db, signedInPerson(), ref)

export const needSection = (library: boolean): void => needSectionOf(signedInPerson(), library)

export const needLibraryVerb = (kind: Parameters<typeof needVerbOf>[1]): void =>
  needVerbOf(signedInPerson(), kind)

export const refersToLibrary = (ref: string): Promise<boolean> => refersTo(askedHere(), ref)

/** The Library as Main has it. */
export const withLibrary = <T>(work: (site: LibrarySite) => Promise<T>): Promise<T> =>
  withLibraryAs(askedHere(), work)

/** What a draft says about going live. */
export const draftNote = (path: string) =>
  `\nA draft: \`crombolo content publish ${path}\` or --publish takes it live.`
