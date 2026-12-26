# 864 — Dictionary changes made from the command line can be undone

**Epic:** P — The command line · **Priority:** should · **Size:** S · **Release:** to be decided
**Depends on:** —

## Story

As someone who changes the dictionary from the command line, I want each change recorded as the back office records it, so that a
mistake can be undone.

## Context

Found while building `831`. A dictionary change made in the back office is recorded, and can be undone there. One made by
`crombolo dictionary set`, `rename`, `move`, `remove` or `import` is not, in a site's own folder or on a hosted one: the audit
log says it happened, and nothing keeps what was there before.

## Acceptance criteria

- [ ] A change by each of the five commands is recorded with who made it and what was there before, here and with `--profile`.
- [ ] It is listed with the back office's changes and undone the same way. An import is undone as one.
- [ ] One that changed nothing, and a dry run, record nothing.
- [ ] `crombolo undo` undoes one, if it undoes the back office's; otherwise the story says when planned which command does.
- [ ] The docs say so, with tests on SQLite and Postgres and release notes.
