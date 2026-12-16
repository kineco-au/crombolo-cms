# 625 — Google Analytics and Matomo

**Epic:** E — Cross-cutting · **Priority:** should · **Size:** M · **Release:** 1.0
**Depends on:** 602

## Story

As whoever runs a site that already uses Google Analytics or Matomo, I want to connect it as
Plausible is connected, so that editors see our own figures and nobody changes tool to get them.

## Context

Split from `602` on 2026-12-16, which holds the decisions that apply here: a package for each tool,
the script waiting for the site's banner, one setup with exceptions, the Analytics tab and Insights.
This story adds no screen.

Read 2026-12-16:

- **Google's Data API** allows a standard property
  [40,000 tokens an hour](https://developers.google.com/analytics/devguides/reporting/data/v1/quotas),
  14,000 of them for one project, and 200,000 a day. A report by page address costs more than
  others, and an answer can say what it cost and what is left. Past a limit it answers 429.
- **Matomo** takes its token [in the body of a POST](https://developer.matomo.org/guides/reporting-api),
  so it stays out of addresses and logs. A token can be limited to that. It answers for one page
  with `Actions.getPageUrl`.

## Plan

1. **`@crombolo/google-analytics`.** Its fields are the measurement ID the script uses, the property's
   number, and a service account's key as Google gives it, which is the secret. It signs its own
   token from that key with `jose`, which the repository has, rather than bring in Google's client.
   It asks for what is left of the quota with each report, and stops asking before it runs out.
2. **`@crombolo/matomo`.** Its fields are the address of the Matomo, which may be anyone's, the site's
   number, and the token. Every call is a POST with the token in its body.
3. **The address somebody gives** for a Matomo is asked by the server, so it goes through
   the guard `602` puts on a Plausible's: refused on a private network unless
   `CROMBOLO_ALLOW_PRIVATE_ADDRESSES` is set.
4. **What a tool cannot answer** is left out of the tab, as `602`'s provider allows, never shown as
   zero.
5. **Docs:** each tool's steps in `docs/analytics.md`, from making the account's key to the first
   figures.

**Order.** Google, Matomo, docs.

**To check first, with a real account of each:**
- Google's names for a page's address, its host, views and visitors, and the access its token asks for.
- How long Google takes to have a day's figures, so the tab does not show today as a fall.
- Whether one page's tab can be one request to Matomo, with its bulk request.

**Risks.**
- **Google's steps are long:** a project, an API turned on, a service account, and that account added
  to the property. `check` has to say which one is missing.
- **Google leaves small numbers out** of some reports, to protect visitors. The tab has to say so
  where it does.
- **New packages** have to be published for the first time, as in `602`.

## Acceptance criteria

- [ ] Each tool is connected, changed and cleared in Settings as Plausible is, and for one website
      alone.
- [ ] Each passes the provider conformance check from `602`.
- [ ] Nothing is fetched from or sent to either until the site's banner says yes, checked in a
      browser, Google's own cookies included.
- [ ] The Analytics tab and Top pages show each tool's figures, and leave out what it cannot answer.
- [ ] A wrong key, a property the account cannot read and a limit reached are each said plainly in
      Settings and by `crombolo analytics check`.
- [ ] Neither secret is in a page, a log, an address, a change, an export or the audit log.
- [ ] `602`'s `crombolo analytics` commands work for both with no command of their own, tested.
- [ ] Unit tests against a stand-in of each. Each is tried once against a real account.
- [ ] `docs/analytics.md` says how to set up each and what is sent to it.
