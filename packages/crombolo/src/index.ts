/**
 * The umbrella package a site installs.
 *
 * A site's `server.ts` is three lines:
 *
 *   import { crombolo } from '@crombolo/crombolo'
 *   import config from './crombolo.config.ts'
 *   Bun.serve(await crombolo(config))
 *
 * A component that names anything here loads this file, so the server itself is loaded only by
 * what starts one or checks a bundle (story 822): import values from `@crombolo/server/site`.
 */
import type * as server from '@crombolo/server'
import type { CromboloConfig, ServerHandle } from '@crombolo/server'
import { assertPortAvailable, loadConfig } from '@crombolo/server/site'

export { type ActionState, type ClientAction, clientAction, type FormValue } from '@crombolo/common'
export type { FormFieldError, PickedForm } from '@crombolo/core'
// Story 273: what a site's own search provider implements, and the checks it is held to.
// Story 565: what a commerce platform's connector implements, and the checks it is held to.
// Story 600: what a translation service's connector implements, and the checks it is held to.
// Story 602: what an analytics tool's provider implements, and the checks it is held to.
export {
  ANALYTICS_TIMEOUT_MS,
  type AnalyticsAddress,
  type AnalyticsCall,
  type AnalyticsConformanceReport,
  AnalyticsError,
  type AnalyticsFailure,
  type AnalyticsField,
  type AnalyticsPageFigures,
  type AnalyticsPageQuery,
  type AnalyticsPeriod,
  type AnalyticsProvider,
  type AnalyticsScript,
  type AnalyticsSecret,
  type AnalyticsSetup,
  type AnalyticsShare,
  type AnalyticsTopAddress,
  type AnalyticsTopQuery,
  analyticsConformance,
  analyticsProviderProblems,
  type BackofficeIndexName,
  type BackofficeSearchEntry,
  type BackofficeSearchHit,
  type BackofficeSearchProvider,
  boundedCommerce,
  boundedTranslation,
  type Catalogue,
  type CatalogueCollection,
  type CatalogueProduct,
  type CatalogueVariant,
  COMMERCE_SORTS,
  type Collection,
  type CollectionReference,
  type CollectionWithProducts,
  type CommerceCall,
  type CommerceChoice,
  type CommerceConformanceReport,
  type CommerceConnector,
  type CommerceContext,
  CommerceError,
  type CommerceFilter,
  type CommerceHandle,
  type CommerceImage,
  type CommerceItem,
  type CommerceKind,
  type CommerceListingPage,
  type CommercePage,
  type CommercePaging,
  type CommerceRef,
  type CommerceSort,
  type CommerceStatus,
  type CommerceWebhook,
  type CommerceWebhookRequest,
  type Customer,
  type CustomerAddress,
  type CustomerOrder,
  type CustomerSignIn,
  type CustomerSignInProvider,
  catalogueProblems,
  commerceBusy,
  commerceConnectorConformance,
  commerceConnectorProblems,
  defineCatalogue,
  foldTag,
  type Money,
  marketOf,
  offeredTag,
  offersPair,
  openTo,
  type Product,
  type ProductOption,
  type ProductQuery,
  type ProductReference,
  type SearchAccess,
  type SearchConformanceReport,
  type SearchItem,
  type SearchKind,
  type SearchMatch,
  type SearchProviderHealth,
  type SiteSearchAnswer,
  type SiteSearchCount,
  type SiteSearchEntry,
  type SiteSearchFilter,
  type SiteSearchHit,
  type SiteSearchProvider,
  type SiteSearchQuery,
  type SiteSearchText,
  type StockedProduct,
  type StockedVariant,
  type StockOptions,
  type StockReport,
  searchProviderConformance,
  searchTerms,
  searchWords,
  type TemporaryOrder,
  type TemporaryOrderLine,
  TRANSLATION_TIMEOUT_MS,
  type TranslatedText,
  type TranslationCall,
  type TranslationCollected,
  type TranslationConnector,
  TranslationError,
  type TranslationLanguages,
  type TranslationOrder,
  type TranslationResult,
  type TranslationSubmitted,
  type TranslationText,
  translationConnectorProblems,
  type Variant,
} from '@crombolo/core'
// Story 189: the site's own tables, declared in its config.
export {
  defineSiteTables,
  type ShapeDatabase,
  type SiteStep,
  type SiteTables,
  type SqlStep,
  type TablesDatabase,
} from '@crombolo/data/store'
export type {
  BlockGridArea,
  BlockGridItem,
  BlockGridValue,
  BlockItem,
  BlockListValue,
  BlockProps,
  BlockPropsOf,
  BlocksProps,
  CSSProperties,
  EmailField,
  EmailForm,
  EmailLayoutProps,
  EmailProps,
  ExcerptSegment,
  ExtraAttributes,
  FormComponent,
  FormMarkup,
  FormMarkupProps,
  FormProps,
  FormSent,
  FormStepProps,
  FormSubmit,
  FormValuesGiven,
  GapProps,
  ImageCropperValue,
  InnerHTML,
  Link,
  MediaWithCrops,
  Menu,
  MenuItem,
  Metadata,
  Navigation,
  PageOutcome,
  PageProps,
  PagePropsOf,
  PropertiesFor,
  PublishedContent,
  PublishedElement,
  PublishedMedia,
  RedirectOptions,
  RedirectRule,
  RedirectTo,
  ReferencesOf,
  RequestMember,
  SearchOptions,
  SearchParams,
  SearchResult,
  SearchResults,
  SeoHeadProps,
  SeoOverrides,
  SeoSiteDefaults,
  TypedElement,
} from '@crombolo/render'
export {
  AntiforgeryMeta,
  actionState,
  asset,
  Blocks,
  type Context,
  createContext,
  Extension,
  type ExtensionProps,
  externalSignInUrl,
  ForgotPasswordForm,
  Form,
  FormField,
  FormStep,
  file,
  Gap,
  Island,
  type IslandLoad,
  type IslandProps,
  type ProviderProps,
  ResetPasswordForm,
  redirect,
  SeoHead,
  SignInForm,
  type SignInFormProps,
  search,
  useContext,
  useId,
  usePage,
} from '@crombolo/render'
export type { Child } from '@crombolo/render/jsx-runtime'
export type {
  AnonymiseRules,
  AzureMediaStoreOptions,
  AzureSchemaStoreOptions,
  B2cFlows,
  CromboloConfig,
  CustomEmailOptions,
  EmailAddress,
  EmailAttachment,
  EmailMessage,
  EmailPort,
  EmailResult,
  GitConfig,
  GitHubOptions,
  IdentityProvider,
  IdentityProviderOptions,
  MediaStore,
  PostmarkOptions,
  ResendOptions,
  S3MediaStoreOptions,
  S3SchemaStoreOptions,
  SchemaStore,
  SearchConfig,
  SearchProviderFactory,
  ServerHandle,
  SesOptions,
} from '@crombolo/server'
export {
  awsIdentityCenter,
  azureMediaStore,
  azureSchemaStore,
  b2c,
  customEmail,
  defineConfig,
  entra,
  fileSystemMediaStore,
  gitHub,
  logEmail,
  mediaStoreFor,
  oidc,
  postmarkEmail,
  REMOTE_API_PATH,
  REMOTE_DISCOVERY_PATH,
  resendEmail,
  s3MediaStore,
  s3SchemaStore,
  sesEmail,
  shopCustomers,
  VERSION,
} from '@crombolo/server/site'

export { defineForm, type FormAskedField, type FormDefinitionOver } from './forms.ts'

/** Boots a site and returns what `Bun.serve` needs, the live-update WebSocket included. */
export async function crombolo(
  overrides: Partial<CromboloConfig> = {},
  cwd = process.cwd(),
): Promise<ServerHandle['serveOptions']> {
  return (await cromboloServer(overrides, cwd)).serveOptions
}

/**
 * Boots a site and returns the server handle: `serveOptions` for `Bun.serve`,
 * and `reloadBundles()` for a host that changes the site's packages while it
 * runs (story 181). `crombolo()` is this, for a `server.ts` that needs neither.
 */
export async function cromboloServer(
  overrides: Partial<CromboloConfig> = {},
  cwd = process.cwd(),
): Promise<ServerHandle> {
  const config = loadConfig(overrides, cwd)
  // The caller is about to serve, so fail here rather than after a migration and a seed.
  await assertPortAvailable(config.port)
  return (await import('@crombolo/server')).createServer(config)
}

/** @deprecated Import it from `@crombolo/crombolo/host`. */
/** @deprecated Import it from `@crombolo/crombolo/host`. */
/** @deprecated Import it from `@crombolo/crombolo/host`. */
export type { BundlePackage, CromboloField, PackageJson } from '@crombolo/backoffice-host'
/** @deprecated Import it from `@crombolo/crombolo/host`. */
/** @deprecated Import it from `@crombolo/crombolo/host`. */
export { peerRangeProblem, validateBundlePackage } from '@crombolo/backoffice-host'
/** @deprecated Import it from `@crombolo/crombolo/bundle`. */
/** @deprecated Import it from `@crombolo/crombolo/bundle`. */
/** @deprecated Import it from `@crombolo/crombolo/bundle`. */
/** @deprecated Import it from `@crombolo/crombolo/bundle`. */
/** @deprecated Import it from `@crombolo/crombolo/bundle`. */
/** @deprecated Import it from `@crombolo/crombolo/host`. */
export type {
  BundleStep,
  BundleTables,
  LiveNode,
} from '@crombolo/data/store'
/** @deprecated Import it from `@crombolo/crombolo/bundle`. */
/** @deprecated Import it from `@crombolo/crombolo/bundle`. */
/** @deprecated Import it from `@crombolo/crombolo/bundle`. */
/** @deprecated Import it from `@crombolo/crombolo/host`. */
export {
  assertBundleTables,
  bundleTablesCompatibility,
  defineBundleTables,
  liveNodes,
} from '@crombolo/data/store'
// Deprecated at the root since 0.34.0 (story 173): each still works here for one
// minor, and moves to the entry point its note names. `docs/api.md`.
/** @deprecated Import it from `@crombolo/crombolo/bundle`. */
/** @deprecated Import it from `@crombolo/crombolo/bundle`. */
/** @deprecated Import it from `@crombolo/crombolo/bundle`. */
/** @deprecated Import it from `@crombolo/crombolo/bundle`. */
/** @deprecated Import it from `@crombolo/crombolo/bundle`. */
/** @deprecated Import it from `@crombolo/crombolo/bundle`. */
/** @deprecated Import it from `@crombolo/crombolo/bundle`. */
/** @deprecated Import it from `@crombolo/crombolo/bundle`. */
/** @deprecated Import it from `@crombolo/crombolo/bundle`. */
/** @deprecated Import it from `@crombolo/crombolo/bundle`. */
/** @deprecated Import it from `@crombolo/crombolo/bundle`. */
/** @deprecated Import it from `@crombolo/crombolo/bundle`. */
/** @deprecated Import it from `@crombolo/crombolo/bundle`. */
/** @deprecated Import it from `@crombolo/crombolo/bundle`. */
/** @deprecated Import it from `@crombolo/crombolo/host`. */
/** @deprecated Import it from `@crombolo/crombolo/host`. */
/** @deprecated Import it from `@crombolo/crombolo/host`. */
/** @deprecated Import it from `@crombolo/crombolo/host`. */
/** @deprecated Import it from `@crombolo/crombolo/host`. */
export type {
  AppAlias,
  BundleCapability,
  BundleCodeCheck,
  BundleCodeInstall,
  BundleCodeOptions,
  BundleDocuments,
  BundleHost,
  BundleLog,
  BundleMethod,
  BundleRedirectInput,
  BundleRedirectRule,
  BundleRedirects,
  BundleReload,
  BundleSection,
  Principal,
  ReloadedBundle,
  ServerBundle,
} from '@crombolo/server'
/** @deprecated Import it from `@crombolo/crombolo/host`. */
export { loadConfig } from '@crombolo/server/site'

/** @deprecated Import it from `@crombolo/crombolo/host`. */
export async function checkBundleCode(
  ...args: Parameters<typeof server.checkBundleCode>
): ReturnType<typeof server.checkBundleCode> {
  return (await import('@crombolo/server')).checkBundleCode(...args)
}

/** @deprecated Import it from `@crombolo/crombolo/host`. */
export async function createServer(
  ...args: Parameters<typeof server.createServer>
): ReturnType<typeof server.createServer> {
  return (await import('@crombolo/server')).createServer(...args)
}

/** @deprecated Import it from `@crombolo/crombolo/host`. */
export async function installBundleCode(
  ...args: Parameters<typeof server.installBundleCode>
): ReturnType<typeof server.installBundleCode> {
  return (await import('@crombolo/server')).installBundleCode(...args)
}
