# 864 — Dictionary changes made from the command line can be undone

**Epic:** P — The command line · **Priority:** should · **Size:** S · **Release:** 0.116.0
**Depends on:** —

## Story

As someone who changes the dictionary from the command line, I want each change recorded as the back office records it, so that a
mistake can be undone.

## Context

Found while building `831`. A dictionary change made in the back office is recorded, and can be undone there. One made by
`crombolo dictionary set`, `rename`, `move`, `remove` or `import` is not, in a site's own folder or on a hosted one: the audit
log says it happened, and nothing keeps what was there before.

**How:** the back office's port records the dictionary's text before and after each write (`recordingDictionaryPort`), and
`crombolo revert <change>` undoes one. The commands write past that port (`writingDictionary`).

**Decided** (2026-12-26): changes gather as the back office's do, into the person's open change until ten minutes pass with none, but
an import is always a change of its own, so that undoing it takes nothing else back.

## Acceptance criteria

- [ ] A change by each of the five commands is recorded with who made it and what was there before, here and with `--profile`.
- [ ] It is listed with the back office's changes and undone the same way. An import is a change of its own, and undoing it
      leaves the person's other edits as they are.
- [ ] One that changed nothing, and a dry run, record nothing.
- [ ] `crombolo revert <change>` undoes one, here and with `--profile`, and each command gives the change's id in `-o json`. No new
      command.
- [ ] The docs say so, with tests on SQLite and Postgres and release notes.
