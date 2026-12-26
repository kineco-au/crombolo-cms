# 878 — A site is connected to Slack

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** the one after 0.116.0
**Depends on:** —

## Story

As an administrator, I want to connect my site to my company's Slack, so that people can be told there what waits on them.

## Context

Accepted by the maintainer, 2026-12-26, from [the proposal](../../proposals/slack.md), which has the design, Slack's rules and the alternatives.

**Decided** (2026-12-26):

- **The app is the company's own,** private to its Slack workspace. No Marketplace listing, and no service of ours in between.
- **It is part of the CMS,** off until a site connects it. An extension would need the right to approve for someone who isn't there.
- **It comes ready to create:** *Connect* opens Slack with everything filled in, and what is left is to approve it, install it and paste its keys back.
  Written steps were thought too technical. The maintainer accepted what Slack's terms say of templates.
- **The first version is notifications and approvals:** this story, `879` to `882` and `885`. Releases made in Slack, and comments answered there, are not in it.
- **A channel is shown names only,** never a note, a reason or a comment, until whoever sets it up chooses otherwise.

## Plan

1. **A trial,** kept out of the product: the connection the site opens itself, and Slack calling the site, with two servers. It settles whether an app
   may update its own message late.
2. **The design board,** for this story, `879`, `880`, `881` and `885` together.
3. **The connection:** opened by the site unless it has a public address and is told to be called there. Kept with its keys, encrypted.
4. **The screen, the commands, the docs.**

## Acceptance criteria

- [ ] The design is approved. Boards 24 to 31 are, 2026-12-26. 22 and 23, connecting, wait for the steps to be tried on Slack's own site: its docs name *Next*,
      *Install to Workspace* and *Allow*, which they lack.
- [ ] An administrator, and nobody else, connects the site, sees which Slack workspace it is, sends a test message, and takes the connection off, which forgets its keys.
- [ ] *Connect* opens Slack with the app filled in: nobody types a permission, an address or an event. The screen shows where each key is found, and one
      that is wrong, or in the other's place, is said as it is pasted.
- [ ] It works for a site with no public address.
- [ ] Called by Slack, a request with a wrong signature, or older than five minutes, is refused.
- [ ] A press or message that Slack sends twice is done once, with several servers too.
- [ ] The keys can be set in the environment instead. They are encrypted, and never shown, logged, exported or carried to another site.
- [ ] A copy of a site posts nothing as the original, and neither does a preview or a rehearsal.
- [ ] Not connected, nothing of it shows but its screen, and nothing calls Slack.
- [ ] `crombolo slack connect`, `status`, `test` and `disconnect`, here and with `--profile`, each run by a test. No key is given as an argument.
- [ ] No test calls Slack itself.
- [ ] The docs say so, with tests on SQLite and Postgres and release notes.
