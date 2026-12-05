/**
 * The supported API for a tool that writes a site from outside this repository:
 * a site's definitions as files (`siteFiles`) and a content bundle, in the formats
 * `crombolo export` writes.
 * `docs/api.md`.
 */

export { type ScaffoldFile, type ScaffoldOptions, scaffoldFiles } from '@crombolo/cli'
export {
  FORM_LEVELS,
  KNOWN_PERMISSIONS,
  levelVerbs,
  MEDIA_LEVELS,
  ObjectTypes,
  PAGE_LEVELS,
  type PermissionLevel,
  PRUNED_PERMISSIONS,
  RETIRED_SECTIONS,
  SECTION_ALIASES,
  toEditorValue,
} from '@crombolo/core'
export { BUILT_IN_MEDIA_TYPES, DEFAULT_DATA_TYPES, SYSTEM_MEMBER_TYPE } from '@crombolo/data'
export {
  aliasFromName,
  BUILTIN_DATA_TYPES,
  builtInMediaTypeSchema,
  fileNameFor,
  hashSchemaSet,
  loadSchemaDirectory,
  type SchemaContentType,
  type SchemaDataType,
  type SchemaGroup,
  type SchemaLanguage,
  type SchemaProperty,
  type SchemaSet,
  type SchemaTypeKind,
  type SetupDomain,
  type SetupWebhook,
  type SiteFile,
  SiteFilesError,
  type SiteFilesOptions,
  siteFiles,
  validateSchemaSet,
  writeContentType,
  writeDataType,
  writeLanguages,
  writeMediaType,
  writeMemberType,
  writeSchemaVersion,
} from '@crombolo/schema'
export { componentAliasesIn, writeDomainsFile, writeUdtAll } from '@crombolo/server'
export {
  BUNDLE_FORMAT_VERSION,
  type BundleBlob,
  type BundleGranular,
  type BundleGranularContext,
  type BundleKind,
  type BundleMember,
  type BundleNode,
  type BundlePeople,
  type BundleSnapshot,
  type BundleUser,
  type BundleUserGroup,
  type BundleValue,
  type BundleVariant,
  bundlePeerRange,
  type ContentSet,
  ELEMENT_FOLDER_TYPE,
  loadBundle,
  newSeal,
  openBundle,
  referenceCandidates,
  WrongPassphraseError,
  writeBundle,
  writeBundlePackage,
} from '@crombolo/transfer'
