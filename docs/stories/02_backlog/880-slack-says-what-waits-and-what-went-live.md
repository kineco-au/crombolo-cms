# 880 — Slack says what waits and what went live

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** 0.120.0
**Depends on:** 878, 879

## Story

As someone who approves, or follows a release, I want Slack to tell me when something waits on me or has happened, so that I needn't keep looking.

## Context

Accepted by the maintainer, 2026-12-26, from [the proposal](../../proposals/slack.md), which has the design, Slack's rules and the alternatives.

Webhooks carry facts and never a note or a release's workspaces by name. A channel is read by people who may have no account on the site, so the same care is needed here.

## Plan

1. **Slack is one more listener** of the events webhooks hear (`content-dispatch.ts`, `subscribersFor`), so what is sent is recorded with the change, claimed by one
   server, tried again, and listed by `crombolo events`. The event says only what happened: names and notes are read as the message is written, by what its
   reader may see.
2. **What is kept** (one migration): each channel's use and detail, each message by what it is about, and what each person wants told.
3. **One message for each request and each release.** An event finds its message and updates it. Several at once become one update, and a channel is sent at
   most one a second.
4. **A channel and people both.** A workflow's channel has the message where one is chosen, and each linked approver has their own unless they turned
   that off. *Approvers only* is no channel.
5. **Telling a person** gets one place to ask what they want (board 27): waiting for my approval, what I sent, mentions and replies, by e-mail and by Slack.
   The e-mails sent today stay as they are for everyone until changed: the first two on, mentions off. `crombolo inbox email` keeps working.
6. **Mentions and replies** go from `page-comments.ts` beside the e-mail: one read first is not sent.
7. **Settings and `crombolo slack channel`,** as boards 24 and 25. A channel renamed is followed by its id, and one the app isn't in is said, with what to do.

## Acceptance criteria

- [x] The design is approved: boards 24 to 31, 2026-12-26.
- [ ] When a stage starts waiting, each of its linked approvers who wants it has a direct message, and the workflow's channel, where it has one, has one: the workspace, who sent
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
