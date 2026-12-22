# 746 — What a submission does is code: an e-mail, an address, a page, a job

**Epic:** J — Forms · **Priority:** must · **Size:** M · **Release:** the one after 0.108.0
**Depends on:** 742

## Story

As a developer, I want to send an e-mail, post to an address and make a page from a form's action
with one call each, so that what the built-in handlers did needs no handler.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-23: a form is a type, a template and an action.
action.

The three handlers (`sendEmail`, `sendToUrl`, `saveAsContent`, [`forms.md`](../../forms.md),
"Handlers") become calls an action makes, each already wrapped so that it is intercepted off the
live site and listed on the card. An e-mail keeps its TSX template and its plain list of captions
and answers when it has none; sensitive answers are left out unless asked for, as today. Making a
page from an entry needs no map where the form's type and the page's share property aliases. Work
that must survive a failure is a job (`site().jobs.enqueue`), where a handler was retried by the
queue.

To be checked in the code: what an action already has for sending e-mail (story `733` shows an
intercepted e-mail as it would look).

## Decisions

Open, each to be asked on its own when this story is planned:

1. **The calls' names and where they hang:** on the entry (`entry.email({ to })`,
   `entry.sendTo(url)`, `entry.saveAs(pageType, { parent })`) (proposed); or on `site()`.
2. **Retries:** each call queues a job and returns (proposed), as a handler was queued; or runs
   in the request and the developer queues what must be retried.
3. **Where a form may send:** today's rules for addresses (`forms.md`, "Where a form may send")
   kept for these calls (proposed).
4. **Secrets** a handler's settings held (the handler secrets table): the site's own
   configuration, read by the action (proposed).

## Acceptance criteria

- [ ] Each call from a form's action does what its handler did: an e-mail with a template and
      without, uploads attached when asked; a post to an address with the same body; a page of a
      type under a parent, published when asked.
- [ ] Off the live site each is intercepted and listed, the e-mail seen as it would look (story
      `733`), and a page made goes to the visit's temporary records.
- [ ] A failure is retried as decided, and shown where failed jobs are.
- [ ] A sensitive answer is left out of an e-mail unless asked for.
- [ ] A test of each call on the live site and intercepted.
- [ ] `docs/forms.md`, `docs/rendering.md` and the release notes.
- [ ] Tests on SQLite and Postgres.
