/**
 * The site's own services for page code (story 206): `site()`, acting as the
 * visitor, and the `Result` its services return. And what a site's named
 * queries are written against (story 189). And `interceptable`, an operation performed
 * only on the live site (story 725), or an action whose writes off it are scratch (story 726).
 * And `formAction`, an action a form is sent to (story 742), with `onApproved` and `onRejected`,
 * which run once someone decides an entry (story 745).
 */
export {
  assertSafeLocation,
  type FieldError,
  isOk,
  isOutcome,
  type MatchHandlers,
  Ok,
  Outcome,
  type OutcomeStatus,
  ok,
  type RedirectStatus,
  type RefusalStatus,
  Result,
} from '@crombolo/core'
export {
  type AnswerGiven,
  type AnswersGiven,
  type CartContext,
  type CartResult,
  cart,
  type DecidedContext,
  type DecidedEntry,
  type EmailToSend,
  type EntryErrors,
  type EntryToSend,
  type FormEntryAction as FormAction,
  formEntryAction as formAction,
  type InterceptableActionOptions,
  type InterceptableAnswering,
  type InterceptableOptions,
  type InterceptablePlace,
  type InterceptRule,
  type InterceptRulePlace,
  interceptable,
  type Listing,
  type ListingChange,
  type ListingFilter,
  type NamedQuery,
  onApproved,
  onRejected,
  type PostedEntry,
  type PostedMemberEntry,
  type QueriesOf,
  type QueryCaller,
  type QueryUser,
  type Register,
  type Scratched,
  type ScratchFile,
  SHOP_NOT_ANSWERING,
  type SiteCarts,
  type SiteCommerce,
  type SiteContent,
  type SiteContentEvent,
  type SiteDocument,
  type SiteDocumentChange,
  type SiteDocumentInput,
  type SiteEmail,
  type SiteEntries,
  type SiteHttp,
  type SiteJobStatus,
  type SiteJobs,
  type SiteMedia,
  type SiteMember,
  type SiteMemberChange,
  type SiteMemberInput,
  type SiteMemberMade,
  type SiteMemberQuery,
  type SiteMembers,
  type SiteQueries,
  type SiteServices,
  type StoredAnswer,
  type StoredEntry,
  site,
  type VisitorCart,
  type VisitScratch,
} from '@crombolo/render'
export type {
  JobInfo,
  JobSchedule,
  SiteEventContext,
  SiteEventHandler,
} from '@crombolo/server'
/** A form's own handlers and validator, typed by the form (story 503). */
export {
  type FormEntry,
  type FormHandler,
  type FormHandlerContext,
  type FormHandlerRunResult,
  type FormValidator,
  type FormValidatorAnswer,
  type FormValues,
  formHandler,
  formValidator,
} from '@crombolo/server'

// Decision 8 of story 209: a browser that loads this has been handed server code.
if (typeof document !== 'undefined')
  throw new Error(
    "@crombolo/crombolo/server only runs on the server; a 'use client' component cannot import it.",
  )
