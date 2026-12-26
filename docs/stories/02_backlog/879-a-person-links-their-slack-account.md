# 879 — A person links their Slack account

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** the one after 0.116.0
**Depends on:** 870, 878

## Story

As someone who works on a site, I want to link my Slack account to mine, so that what I do in Slack is done as me and nobody else can do it.

## Context

Accepted by the maintainer, 2026-12-26, from [the proposal](../../proposals/slack.md), which has the design, Slack's rules and the alternatives.

A button that approves is as good as a sign-in, so an e-mail address that matches is not enough.

**Decided** (2026-12-26): each person links their own. An administrator can only remove a link.

## Acceptance criteria

- [x] The design is approved: boards 24 to 31, 2026-12-26.
- [ ] From Slack or from *Your profile*, a person links their account, signed in to the back office, after being asked. Both accounts are named.
- [ ] The link offered in Slack works once, for a short time, and only for the Slack account it was given to.
- [ ] Nobody can link someone else's, an administrator included, on any screen, by a command or over the remote protocol.
- [ ] A Slack account is linked to one person, and a person to one Slack account.
- [ ] *Your profile* shows it, and unlinks it. An administrator can unlink anyone's.
- [ ] Someone disabled or deleted on the site can do nothing from Slack from then on.
- [ ] Linking and unlinking are in the audit log.
- [ ] `crombolo slack link` and `unlink`, here and with `--profile`, each run by a test. Linking ends in the browser.
- [ ] The docs say so, with tests on SQLite and Postgres and release notes.
