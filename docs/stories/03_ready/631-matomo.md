# 631 — Matomo

**Epic:** E — Cross-cutting · **Priority:** should · **Size:** S
**Depends on:** 602

## Story

As whoever runs a site that already uses Matomo, I want to connect it as Plausible is connected, so
that editors see our own figures and nobody changes tool to get them.

## Context

Split from `625` on 2026-12-17, so that Google Analytics can be built on its own. `602` holds the
decisions that apply here: a package for each tool, the script waiting for the site's banner, one
setup with exceptions, the Analytics tab and Insights. This story adds no screen.

**Matomo** (read 2026-12-16) takes its token
[in the body of a POST](https://developer.matomo.org/guides/reporting-api), so it stays out of
addresses and logs. A token can be limited to that. It answers for one page with
`Actions.getPageUrl`.

## Plan

1. **`@crombolo/matomo`.** Its fields are the address of the Matomo, which may be anyone's, the site's
   number, and the token, which is the secret. Every call is a POST with the token in its body.
2. **The address somebody gives** is asked by the server, so it goes through the guard `602` puts on
   a Plausible's: refused on a private network unless `CROMBOLO_ALLOW_PRIVATE_ADDRESSES` is set.
3. **What Matomo cannot answer** is left out of the tab, as `602`'s provider allows, never shown as
   zero.
4. **Docs:** its steps in `docs/analytics.md`, from making the token to the first figures.

**To check first, with a real Matomo:** whether one page's tab can be one request, with its bulk
request.

**Risk.** A new package has to be published for the first time, as in `602`.

## Acceptance criteria

- [ ] The token comes from the environment, `MATOMO_TOKEN`, read in the config, never typed into the back office or kept in the database; Settings shows it as set there or not set, and the Analytics card carries the warning while it is not set (story `602`, changed 2026-12-18).
- [ ] Matomo is connected, changed and cleared in Settings as Plausible is, and for one website alone.
- [ ] It passes the provider conformance check from `602`.
- [ ] Nothing is fetched from or sent to it until the site's banner says yes, checked in a browser,
      its own cookies included.
- [ ] The Analytics tab and Top pages show its figures, and leave out what it cannot answer.
- [ ] A wrong token, a site the token cannot read, and an address that does not answer or is refused
      are each said plainly in Settings and by `crombolo analytics check`.
- [ ] The token is in no page, log, address, change, export or audit log entry.
- [ ] `602`'s `crombolo analytics` commands work for it with no command of its own, tested.
- [ ] Unit tests against a stand-in. It is tried once against a real Matomo.
- [ ] `docs/analytics.md` says how to set it up and what is sent to it.
