# 625 — Google Analytics

**Epic:** E — Cross-cutting · **Priority:** should · **Size:** M · **Release:** 1.0
**Depends on:** 602

## Story

As whoever runs a site that already uses Google Analytics, I want to connect it as Plausible is
connected, so that editors see our own figures and nobody changes tool to get them.

## Context

Split from `602` on 2026-12-16, which holds the decisions that apply here: a package for each tool,
the script waiting for the site's banner, one setup with exceptions, the Analytics tab and Insights.
This story adds no screen. Matomo was part of it until 2026-12-17 and is now `631`.

**Google's Data API** (read 2026-12-16) allows a standard property
[40,000 tokens an hour](https://developers.google.com/analytics/devguides/reporting/data/v1/quotas),
14,000 of them for one project, and 200,000 a day. A report by page address costs more than others,
and an answer can say what it cost and what is left. Past a limit it answers 429.

## Plan

1. **`@crombolo/google-analytics`.** Its fields are the measurement ID the script uses, the property's
   number, and a service account's key as Google gives it, which is the secret. It signs its own
   token from that key with `jose`, which the repository has, rather than bring in Google's client.
   It asks for what is left of the quota with each report, and stops asking before it runs out.
2. **What Google cannot answer** is left out of the tab, as `602`'s provider allows, never shown as
   zero.
3. **Docs:** its steps in `docs/analytics.md`, from making the account's key to the first figures.

**To check first, with a real account:**
- Google's names for a page's address, its host, views and visitors, and the access its token asks for.
- How long Google takes to have a day's figures, so the tab does not show today as a fall.

**Risks.**
- **Google's steps are long:** a project, an API turned on, a service account, and that account added
  to the property. `check` has to say which one is missing.
- **Google leaves small numbers out** of some reports, to protect visitors. The tab has to say so
  where it does.
- **A new package** has to be published for the first time, as in `602`.

## Progress

**A test account, working since 2026-12-23.** For the one try against a real account:

- **Done:**
  - a Google Cloud project, `cms-analytics-test-1dc54d`, with the Google Analytics Data API turned on;
  - a service account in it, `crombolo-analytics@cms-analytics-test-1dc54d.iam.gserviceaccount.com`, and its JSON key;
  - the key, held as base64 in the maintainer's local `.env` as `GOOGLE_ANALYTICS_KEY`, never in the repository;
  - a Google Analytics account, whose property the service account can read: signed in with the key, the Data API's metadata, a 28-day report and a live report all answered, with no rows while nothing is counted.
  - the property's Web data stream. A page on `localhost` with Google's tag sent a visit, and the live report gave it back in about 20 seconds: the stream takes visits from any host, whatever its own address.
- **Tried,** 2026-12-25, with the built provider: the check, a page's figures and the top pages answered, and a wrong key and a property it can't read were each refused plainly.

**Found while setting it up:**

- **New Google Cloud organisations block service account keys by default** (`iam.disableServiceAccountKeyCreation`). It was lifted for the test project alone, by an organisation administrator who first gave themselves Organization Policy Administrator. A site setting this up will meet the same block, so the steps in `docs/analytics.md` give the way round it, and `check` names the block when Google refuses a key.
- **Google is blocking the `analytics.edit` and `analytics.manage.users` scopes for `gcloud`'s own sign-in.** So the property, its stream and the Viewer are set up in the Analytics web pages, not by script.
- **Analytics may refuse a new service account** with *This email doesn't match a Google Account*. Two days later it took the same address. `docs/analytics.md` says to try again later.
- **A key held as base64** survives a host's settings page where the raw JSON may not. Accept both.

## Acceptance criteria

- [x] The service account's key comes from the environment, `GOOGLE_ANALYTICS_KEY`, read in the config, never typed into the back office or kept in the database; Settings shows it as set there or not set, and the Analytics card carries the warning while it is not set (story `602`, changed 2026-12-18).
- [x] Google Analytics is connected, changed and cleared in Settings as Plausible is, and for one
      website alone.
- [x] It passes the provider conformance check from `602`.
- [x] Nothing is fetched from or sent to Google until the site's banner says yes, checked in a
      browser, Google's own cookies included.
- [x] The Analytics tab and Top pages show its figures, and leave out what it cannot answer.
- [x] A wrong key, a property the account cannot read and a limit reached are each said plainly in
      Settings and by `crombolo analytics check`.
- [x] `GOOGLE_ANALYTICS_KEY` takes the key's JSON as Google gives it, or as base64.
- [x] `docs/analytics.md` gives the way round an organisation that blocks service account keys.
- [x] The account's key is in no page, log, address, change, export or audit log entry.
- [x] `602`'s `crombolo analytics` commands work for it with no command of its own, tested.
- [x] Unit tests against a stand-in. It is tried once against a real account.
- [x] `docs/analytics.md` says how to set it up and what is sent to Google.

  Two are open. "Nothing is fetched from or sent to Google" is checked in a browser by
  `tests/browser/analytics.browser.ts`, which CI runs; the unit tests hold the same of the script. "Unit
  tests against a stand-in" are built and pass; the one try against a real account is
  `tests/live/analytics-google.live.ts`, run 2026-12-25.

## Implementation

Built 2026-12-25 on `story-625`.

- **`@crombolo/google-analytics`,** `googleAnalytics({ key, address, timeoutMs })`, id `google-analytics`.
  Fields `measurement` (first, so it is the public ID the Delivery API gives) and `property`, both
  required. `address` is a stand-in for Google, for tests. Its one dependency beyond core is `jose`.
- **The key** (`src/key.ts`): JSON, or base64 of it; an RS256 assertion for
  `https://oauth2.googleapis.com/token`, scope `analytics.readonly`, an hour long; the token kept in
  memory until five minutes before it runs out, and asked for once more if Google withdraws it early.
- **The tag:** loaded by the same loader. `send_page_view: false`, and a `page_view` for each page with its
  address and title then, sent to this measurement ID alone. Google still counts page changes by
  browser history where the stream's enhanced measurement has them on, whatever the script says, so the
  docs have it turned off in the stream.
- **Reports:** a page is one `batchRunReports` of four; top pages two `runReport`s. Views are
  `screenPageViews`, visitors `activeUsers`, which Analytics' own reports call users. `sessionSource`,
  `deviceCategory`, `date`. Rows whose path is `(not set)` or `(other)` are left out of Top pages.
- **Quota** (`src/quota.ts`): with fewer than 200 tokens left, or twice the dearest answer, Google is not
  asked for an hour, or until midnight Pacific when the day's are nearly gone. Each server keeps its own count.
- **Refusals** mark the connection as Plausible's do: `key` for the key, `site` for the API off and a
  property not readable. Google answers 403 for both a property the account can't read and one that is
  not there, so one message says both.
- **The contract grew by one field:** `note` on a page's figures, for small numbers left out, shown on
  the tab and by `analytics page`. Top pages has no place for it.
- **What figures need** is now said in the tool's own words (`missing()`), as an *API key* is another
  thing in Google Cloud: on the tab, Top pages, Check and the commands.
- **Tests:** `tests/google-analytics.test.ts`, with `tests/support/google-analytics.ts` standing in for
  Google and checking the signature, audience, scope and times; the script in
  `tests/analytics-front-end.test.ts`.

**Gaps.** An hour's wait can be longer than Google's own refill. A domain with a port is asked for as it is
given, as for Plausible. On the test property, with one visit, a tab cost 4 tokens and the top pages 2.

**Released in 0.111.1,** 2026-12-25: the browser suite passed in CI on its commit, 265 tests.
