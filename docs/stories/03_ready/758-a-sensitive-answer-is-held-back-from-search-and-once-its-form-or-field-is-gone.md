# 758 — A sensitive answer is held back from search, and once its form or field is gone

**Epic:** I — Hardening · **Priority:** must · **Size:** S · **Release:** 0.108.0
**Depends on:** none

## Story

As a site's owner, I want a sensitive answer held back everywhere from someone without *See
sensitive answers*, so that marking a field sensitive means what it says.

## Context

Found planning story `744`, 2026-12-22, read from the code. Two ways round the permission, each
needing a back-office account that may read form entries:

- **Search:** the entries' search matches every stored answer
  (`FormEntryRepository.list`, `packages/data/src/repositories/form-entries.ts`), whoever asks. The
  answer reads *Withheld*, but the entry being found says that the guess was right, so a phone
  number can be worked out a digit at a time.
- **A deleted form or field:** what is sensitive is read from the form as it is now
  (`redactSensitive`, `packages/server/src/forms.ts`). Once a form is deleted, or a field is taken
  out of it, nothing says that the stored answers were sensitive, and an open entry shows them.

Story `744` rebuilds the entries' lists for 0.109.0 and keeps both rules.

## Decisions

Taken 2026-12-22: fixed in 0.108.0, ahead of story `744`.

1. **Search** skips sensitive answers for someone without the permission, and matches them for
   someone with it.
2. **An answer whose form or field is gone** is *Withheld* from someone without the permission,
   whatever it was, since nothing says any longer whether it was sensitive.

## Acceptance criteria

- [ ] Tests first show both today.
- [ ] A search by someone without the permission finds no entry by a sensitive answer, its label
      included, and by one whose form or field is gone; the totals say nothing either. With the
      permission it finds them.
- [ ] An entry of a deleted form, and one with an answer to a deleted field, read *Withheld* for
      those answers without the permission, and show them with it.
- [ ] The same on every way in, each traced and tested: the Inbox, a form's own list, the CSV, the
      files received with entries, the live side's Inbox through another site's account, the
      `crombolo forms entries` and `crombolo inbox` commands, and the MCP server's.
- [ ] Tests on SQLite and Postgres.
- [ ] `docs/forms.md`, and the release notes under `### Security`.
