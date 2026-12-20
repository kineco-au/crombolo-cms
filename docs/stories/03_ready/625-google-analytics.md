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
- [ ] The account's key is in no page, log, address, change, export or audit log entry.
- [ ] `602`'s `crombolo analytics` commands work for it with no command of its own, tested.
- [ ] Unit tests against a stand-in. It is tried once against a real account.
- [ ] `docs/analytics.md` says how to set it up and what is sent to Google.
