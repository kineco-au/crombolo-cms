# 896 — Two workspaces can each add a language

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** —
**Depends on:** 888

**Abandoned** 2026-12-28: superseded by `946`, which makes languages settings of the whole site, never changed in a workspace.

## Story

As someone who added a language in a workspace, I want to publish it although somebody else has published another, so that neither of us loses ours.

## Context

Asked for by people who host Crombolo, 2026-12-26, on 0.115.0. `languages.ts` is compared as text. Two workspaces open at once, one adding Danish and the other
French: the second to publish is refused as changed in both, updating from Main keeps the conflict, and the ways on are to take one side, which drops the
other's language, or to write the file by hand. A type's file is joined as a type (`723`), and the dictionary by item.

## Acceptance criteria

- [ ] Languages are joined by their code: one added, changed or removed on one side alone comes through, on publishing and on updating from Main.
- [ ] A conflict is only the same setting of the same language changed on both sides, a language changed on one and removed on the other, or two defaults. It names the
      language and the setting.
- [ ] A file written by hand that can't be read as a plain list is compared as text, as now.
- [ ] No new command: `crombolo workspace update`, `publish` and `resolve` do the same. The docs say so, with tests on SQLite and Postgres and release notes.
