/**
 * Publishing for back-office code (story 785): save a page, take it down or bring it back in a
 * workspace, and publish or schedule that, each one request, as the back office's own buttons do.
 * Its own subpath because the consumer is a browser bundle; nothing here imports anything server-side.
 * May change in a minor release until story 618 settles what 1.0 promises.
 *
 *   import { publishWorkspace, saveDraft } from '@crombolo/crombolo/publishing'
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
