# 880 — Slack says what waits and what went live

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** the one after 0.116.0
**Depends on:** 878, 879

## Story

As someone who approves, or follows a release, I want Slack to tell me when something waits on me or has happened, so that I needn't keep looking.

## Context

Accepted by the maintainer, 2026-12-26, from [the proposal](../../proposals/slack.md), which has the design, Slack's rules and the alternatives.

Webhooks carry facts and never a note or a release's workspaces by name. A channel is read by people who may have no account on the site, so the same care is needed here.

## Acceptance criteria

- [x] The design is approved: boards 24 to 31, 2026-12-26.
- [ ] When a stage starts waiting, each of its linked approvers has a direct message, or the workflow's channel has one: the workspace, who sent
      it, what it changes and what it takes away, by name, and *Review*, which opens it in the back office.
- [ ] The sender is told it was approved or sent back.
- [ ] A release's channel has one message for each release, kept up to date: its workspaces, its time, and that it was published, or can't be and why.
- [ ] Someone mentioned or answered in a comment has a direct message, with a link to it.
- [ ] One message for each request, updated as it moves on. If Slack won't have it updated, a new one says so.
- [ ] A direct message holds only what that person may open. A channel holds names only until it is set to hold notes
      too, and never a page's own text.
- [ ] A workflow's channel and the releases' are chosen in Settings. Each person chooses in *Your profile* what reaches them there.
- [ ] Nothing waits on Slack: with it down, a publish is as fast, and what was to be sent is tried again and seen in `crombolo events status`.
- [ ] Slack's limit of about one message a second for a channel is kept to.
- [ ] `crombolo slack channel` lists and sets what is told where, here and with `--profile`, run by a test.
- [ ] The docs say so, with tests on SQLite and Postgres and release notes.
