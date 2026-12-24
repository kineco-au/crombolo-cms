/**
 * Publishing for back-office code (story 785): save a draft, publish, schedule, unpublish,
 * bring back, and publish or schedule a workspace, each one request that takes the route the site's own buttons take. Its own
 * subpath because the consumer is a browser bundle; nothing here imports anything server-side.
 * May change in a minor release until story 618 settles what 1.0 promises.
 *
 *   import { publish } from '@crombolo/crombolo/publishing'
 */
/** @mayChange until story 618. */
export {
  bringBack,
  type PageValues,
  type PublishedPage,
  type PublishingAnswer,
  type PublishingDone,
  type PublishingOptions,
  type PublishingPlace,
  type PublishingRefused,
  type PublishingScheduled,
  type PublishingWaits,
  publish,
  publishWorkspace,
  saveDraft,
  schedule,
  unpublish,
} from '@crombolo/backoffice-host/publishing'
