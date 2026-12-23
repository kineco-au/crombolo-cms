/**
 * The supported API for a server bundle's author (story 173): what a bundle's
 * factory returns, what its handlers are given, and the builder for tables of
 * its own. `docs/api.md`, and `docs/bundles.md` Part 3.
 *
 * A wired bundle is trusted code in the server process; this is a stability
 * boundary, not a sandbox.
 */

export {
  type RouteContext,
  type RouteHandler,
  type RouteMethod,
  type RouteOptions,
  route,
} from '@crombolo/common'
export {
  assertBundleTables,
  type BundleStep,
  type BundleTables,
  bundleTablesCompatibility,
  defineBundleTables,
  type TablesDatabase,
} from '@crombolo/data'
export type {
  AppAlias,
  BundleCaller,
  BundleCapability,
  BundleDocuments,
  BundleEventHandler,
  BundleEvents,
  BundleField,
  BundleFieldInputProps,
  BundleFiles,
  BundleFunction,
  BundleFunctionContext,
  BundleFunctionFailure,
  BundleFunctionResult,
  BundleHost,
  BundleIdentityProviders,
  BundleJob,
  BundleLiveSite,
  BundleLiveSiteContext,
  BundleLiveSiteLink,
  BundleLog,
  BundleMedia,
  BundleMediaCreate,
  BundleMediaDeclaration,
  BundleMediaItem,
  BundleMediaMetadata,
  BundleMediaRefusal,
  BundleMediaUpdate,
  BundleMember,
  BundleMethod,
  BundleRedirectInput,
  BundleRedirectRule,
  BundleRedirects,
  BundleRoute,
  BundleRouteContext,
  BundleScreen,
  BundleScreenContext,
  BundleScreenHandler,
  BundleSection,
  BundleSide,
  ExtensionSectionAlias,
  ImageLocation,
  JobInfo,
  JobSchedule,
  JobStatus,
  MergeChoice,
  MergeChoiceOption,
  OwnerJobs,
  Principal,
  ProviderOverrideInput,
  ServerBundle,
} from '@crombolo/server'
