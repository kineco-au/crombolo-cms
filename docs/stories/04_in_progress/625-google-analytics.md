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
- **Still to do:** try the built provider against it.

**Found while setting it up:**

- **New Google Cloud organisations block service account keys by default** (`iam.disableServiceAccountKeyCreation`). It was lifted for the test project alone, by an organisation administrator who first gave themselves Organization Policy Administrator. A site setting this up will meet the same block, so the steps in `docs/analytics.md` give the way round it, and `check` names the block when Google refuses a key.
- **Google is blocking the `analytics.edit` and `analytics.manage.users` scopes for `gcloud`'s own sign-in.** So the property, its stream and the Viewer are set up in the Analytics web pages, not by script.
- **Analytics may refuse a new service account** with *This email doesn't match a Google Account*. Two days later it took the same address. `docs/analytics.md` says to try again later.
- **A key held as base64** survives a host's settings page where the raw JSON may not. Accept both.

## Acceptance criteria

- [ ] The service account's key comes from the environment, `GOOGLE_ANALYTICS_KEY`, read in the config, never typed into the back office or kept in the database; Settings shows it as set there or not set, and the Analytics card carries the warning while it is not set (story `602`, changed 2026-12-18).
- [ ] Google Analytics is connected, changed and cleared in Settings as Plausible is, and for one
      website alone.
- [ ] It passes the provider conformance check from `602`.
- [ ] Nothing is fetched from or sent to Google until the site's banner says yes, checked in a
      browser, Google's own cookies included.
- [ ] The Analytics tab and Top pages show its figures, and leave out what it cannot answer.
- [ ] A wrong key, a property the account cannot read and a limit reached are each said plainly in
      Settings and by `crombolo analytics check`.
- [ ] `GOOGLE_ANALYTICS_KEY` takes the key's JSON as Google gives it, or as base64.
- [ ] `docs/analytics.md` gives the way round an organisation that blocks service account keys.
- [ ] The account's key is in no page, log, address, change, export or audit log entry.
- [ ] `602`'s `crombolo analytics` commands work for it with no command of its own, tested.
- [ ] Unit tests against a stand-in. It is tried once against a real account.
- [ ] `docs/analytics.md` says how to set it up and what is sent to Google.
