# 704 — A merge choice's default can follow who merges

**Epic:** S — Workspaces and changes · **Priority:** could · **Size:** S · **Release:** next
**Depends on:** 696, 702

## Story

As whoever declares a merge choice (an extension, or the site's config), I want its default to
depend on who is merging, so that a site's editors default to "Wait for the next release" while
its publishers default to "Publish now", and nobody has to remember to change it.

## Context

A merge choice (696, 702) has one default for everyone. Often the safe answer for one group is
the wrong one for another, so people either change it on every merge or leave a default that
suits nobody.

Asked for by another session.

## Decisions

1. **The sender's groups decide** for a sent workspace (maintainer, 2026-12-21): the sender sees
   their group's default at *Send for approval*, and that is what the last approval records unless
   the sender or an approver changes it (696). The default never shifts after sending.

## Proposed

- A declared choice may give `defaults`: user group aliases mapped to option keys, beside
  `default`. Whoever merges gets the option of the first of their groups listed, otherwise
  `default`. Each option must be one of the choice's own, checked at start-up as 696's are.
- Used everywhere a default is: shown in the merge view and *Send for approval*, taken when a
  merge or send leaves the choice out (CLI, API, import staging). For a sent workspace, the default
  is the sender's, taken at the send (decision 1).
- Recorded as today: the change's `choices` says the answer was a default (`default: true`).
- Nothing changes for a choice without `defaults`.

## Acceptance criteria

- [ ] A choice with `defaults` shows each group its own default, and a merge or send that leaves
      it out records that default.
- [ ] An unknown option or group in `defaults` refuses to start, naming it.
- [ ] Without `defaults`, nothing changes.
- [ ] Tests, docs (`docs/extensions.md` "Choices on a merge", `docs/configuration.md` for 702's),
      release notes.
