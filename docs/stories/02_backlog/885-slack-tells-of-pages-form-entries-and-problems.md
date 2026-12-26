# 885 — Slack tells of pages, form entries and problems

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** the one after 0.116.0
**Depends on:** 880, 883, 884

## Story

As someone who looks after a site, I want Slack to say what was published, that a form was filled in and that something is wrong, so that the right people see it.

## Context

Asked for by the maintainer, 2026-12-26, as part of the first version of [Slack](../../proposals/slack.md). Publishing raises events today; the other two are `883` and `884`.

## Acceptance criteria

- [x] The design is approved: boards 24 to 31, 2026-12-26.
- [ ] Each of the three has a channel of its own choosing, or none, and none is on until it is chosen.
- [ ] **Pages:** published and taken down, by name, by whom and in which languages, with a link. Narrowed to a part of the site or to page types. A
      publish of many pages is one message.
- [ ] **Form entries:** the form, when, and *Open*, which needs the right to read it. Never an answer. A channel can be chosen for one form. Many
      in a short time are one message with how many.
- [ ] **Problems:** what is wrong in the words of the health check, with a link. The same message says when it is right again.
- [ ] A workspace or release that can't be published is among them, said once.
- [ ] `crombolo slack channel` sets each, here and with `--profile`, run by a test.
- [ ] The docs say so, with tests on SQLite and Postgres and release notes.
