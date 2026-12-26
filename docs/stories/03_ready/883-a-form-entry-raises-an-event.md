# 883 — A form entry raises an event

**Epic:** J — Forms · **Priority:** should · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who looks after a site, I want to be told when a form is filled in, so that I can answer it without writing code for each form.

## Context

Asked for by the maintainer, 2026-12-26, for Slack (`885`). Read in the code at 0.115.0: a form's action can e-mail or call another service itself
(`site().http.post`, story `746`), but no webhook hears an entry, and no event is raised for one.

## Plan

1. **Raised where an entry is kept** (`keepForGood`, `packages/server/src/site-entries.ts`), on the same transaction, and by the decision in the Inbox and
   `crombolo forms entries`. An entry of a type that isn't a form's raises it too, under its own name.
2. **On a live site** (`docs/configuration.md`, "Form entries on the live site") the event is written where the entry is, and heard by the servers there.
3. **Narrowed by form:** a webhook gains `forms`, beside its types and workflows, in the screen, the command and the remote protocol. None chosen is all.
4. **For site code and extensions** it joins the events they hear. An extension is told only if it was given the permission to read entries.

## Acceptance criteria

- [ ] An entry kept raises `Crombolo.FormEntryReceived`, once, in the transaction that keeps it: the form, the entry's key, the page it was sent
      from, when, and whether it waits for approval. Never an answer.
- [ ] A webhook can hear it, and be narrowed to some forms, in the back office and with `crombolo webhooks`.
- [ ] An entry decided raises one too, saying approved or rejected and by whom.
- [ ] Nothing is raised for an entry refused, taken for spam, sent from a preview, or that a form doesn't keep.
- [ ] A site with a live site raises it on the side that keeps the entry.
- [ ] Site code and extensions can hear it. An extension needs permission to read entries.
- [ ] The docs say so, with tests on SQLite and Postgres and release notes.
