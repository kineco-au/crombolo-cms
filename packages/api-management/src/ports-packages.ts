/**
 * Created packages: the definitions the Packages section builds, and the zip a
 * download turns one into. `docs/bundles.md`.
 *
 * The port hands back built bytes rather than a path, because the artifact is
 * never stored — it is serialized when it is asked for, so it cannot be stale.
 */
import type { Page, SkipTake } from '@crombolo/core'
import type { Principal } from './router.ts'

/** On a download: how many of the items in it were never published, and are drafts (story 994). */
export const DRAFTS_IN_IT_HEADER = 'crombolo-drafts'

/** On a download: how many pages in it are for named members it leaves out (story 1019). */
export const MEMBERS_LEFT_OUT_HEADER = 'crombolo-members-left-out'

/** What a package would contain, in the aliases and keys the contract uses. */
export interface PackageDefinitionInput {
  name: string
  /** The content subtree's root, by key, or null when none is picked. */
  contentNodeId: string | null
  contentLoadChildNodes: boolean
  mediaIds: string[]
  mediaLoadChildNodes: boolean
  /** Null and empty mean the same thing; the contract allows both. */
  elementIds: string[] | null
  contentTypes: string[]
  mediaTypes: string[]
  dataTypes: string[]
  templates: string[]
  partialViews: string[]
  stylesheets: string[]
  scripts: string[]
  languages: string[]
  dictionaryItems: string[]
}

export interface PackageDefinition extends PackageDefinitionInput {
  id: string
}

export type PackageWriteResult =
  | { ok: true; id: string }
  | { ok: false; status: PackageWriteStatus }

export type PackageWriteStatus = 'NotFound' | 'DuplicateName' | 'InvalidName'

/** A built package, ready to send. */
export interface BuiltPackage {
  fileName: string
  contentType: string
  /** Owns its buffer, so it can be a response body without a copy. */
  bytes: Uint8Array<ArrayBuffer>
  /** Pages and Library items in it that were never published, as they stand in draft. */
  drafts: number
  /** How many pages in it are for named members who are left out: whoever asked may not see members. */
  membersLeftOut: number
}

export interface PackagePort {
  /** Where the Marketplace view points; from the site's configuration. */
  marketplaceUrl(): string
  list(paging: SkipTake): Promise<Page<PackageDefinition>>
  byId(id: string): Promise<PackageDefinition | undefined>
  create(input: PackageDefinitionInput, id: string | undefined): Promise<PackageWriteResult>
  update(id: string, input: PackageDefinitionInput): Promise<PackageWriteResult>
  remove(id: string): Promise<'deleted' | 'notFound'>
  /**
   * Serializes and packs the definition now; undefined when it is gone. Media
   * files are carried only when asked for (story 195). Refused, with why, where it holds what
   * `person` may not have (story 994); nobody named is the site's own operator.
   */
  build(
    id: string,
    options?: { withMedia?: boolean; person?: Principal },
  ): Promise<BuiltPackage | { refused: string } | undefined>
}
