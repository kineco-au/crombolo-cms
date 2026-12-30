# 885 — Slack tells of pages, form entries and problems

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.120.0
**Depends on:** 880, 883, 884

## Story

As someone who looks after a site, I want Slack to say what was published, that a form was filled in and that something is wrong, so that the right people see it.

## Context

Asked for by the maintainer, 2026-12-26, as part of the first version of [Slack](../../proposals/slack.md). Publishing raises events today; the other two are `883` and `884`.

## Plan

1. **Three more uses of a channel** (`880`), each off until one is chosen, with boards 24 and 25's settings.
2. **Pages:** from the publish and unpublish events, gathered for a minute by who did it, so a publish of many is one message with three names and how many more.
   A page only some people may see isn't named in a channel: *1 page for members only*.
3. **Form entries** (`883`): gathered for ten minutes once more than three come in. A channel for a form wins over the channel for all.
4. **Problems** (`884`), a server short of memory, and a workspace or release that can't be published. One message for each, updated when it is right again.
5. **`crombolo slack channel`** sets each, with what narrows it.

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
