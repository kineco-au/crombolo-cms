# 878 — A site is connected to Slack

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** 0.117.0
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

## To decide

1. **How Slack reaches the site.** a. The site opens the connection itself, and that is the only way (recommended): it works everywhere, public or private. The
   criterion on signatures then goes. b. That, or Slack calls the site's public address where a site is set up so.

## Plan

1. **A trial,** kept out of the product: an app made from a link on Slack's own site, its two keys, a connection opened by the site, and two servers at once.
   It settles the steps' words on boards 22 and 23, whether a button's message can be updated late, and which server a press reaches.
2. **What is kept** (one migration): the connection, one for a site, with its two keys sealed as a webhook's typed headers are (`secrets.ts`), and a
   table of what Slack sent, by its id, so that a press is done once. Without `CROMBOLO_SECRET_KEY` the screen says it is needed. Keys set in the
   environment win, and the screen says so and hides the fields.
3. **A client of our own,** `packages/server/src/slack/`: the few calls it needs, over `fetch`, and the connection over `WebSocket`. No Slack package. Slack's
   address can be set for tests alone, and the suite runs against a stand-in.
4. **Who opens it:** each server that runs jobs. A press is written to the table first, acknowledged, and then done by whichever server claims it.
5. **A copy is not the original.** The connection remembers the back office's address and the environment (`CROMBOLO_ENVIRONMENT`) it was made in. Where
   either differs, nothing connects or is sent, and the screen says which site it belongs to, with *Connect this site instead*. It is left
   out of exports, pushes, pulls and changes, and a preview or a rehearsal never reaches it.
6. **The screen** in Settings, for administrators, as boards 22 to 25, then `crombolo slack connect`, `status`, `test` and `disconnect`, here and over the
   remote protocol, with a capability. The keys are asked for, or read from a file or standard input.
7. **The health check** *Slack* warns when it is connected and can't reach Slack.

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
