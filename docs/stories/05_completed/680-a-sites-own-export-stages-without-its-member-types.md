# 680 — A site's own export stages without its member types

**Epic:** I — Hardening · **Priority:** should · **Size:** S
**Depends on:** 657

## Story

As someone staging one site's export onto another as a change, I want the export's member types left
out and named, rather than the whole site refused, so that a site with its own member types can still
be staged as story 399 allows.

## Context

Story 657 holds every file a staged site carries to `changeFileProblem`, and refuses the whole bundle
for the first one it fails. A member type fails it (story 540: "the site's own setting and changed only
in Main, so a change does not carry it"). But `crombolo site export` writes every definition under the
schema folder, member types included (`schemaFilesIn`, `schema-transfer.ts:302`), so any site with a
member type of its own now makes an export that `crombolo changes stage <dir>` and
`changes/from-site` refuse with `bad-path`:

```
It carries a file no change may
Its file "schema/member-types/Member.type.ts" is a member type, which is the site's own setting and
changed only in Main, so a change does not carry it.
```

A value migration and a group file under another casing are refused for a reason that belongs to the
file (code, or a group not held to its guard). A member type is refused only because a change does not
carry one, which says to leave it out, as a change built in a workspace already does.

## Decisions

Taken 2026-12-19, planning this story.

- **Every member type the export carries is named** as left out, whether or not it differs from
  this site's, in one line, approved: "Member types can't be staged, so these were left out:
  <names>." The command line's text says the same; `-o json` lists them as `memberTypes`.
- **A packed change** (from a workspace) still refuses a member type: one never carries it, so one
  there is a broken bundle.
- **Ships with the next minor release,** not as a 0.105.x patch.

## Acceptance criteria

- [x] Staging a site bundle leaves each member type out, staging the rest, and the answer names each one
      left out (alongside `leftOut`, or as its own list), in the API, `crombolo changes stage -o json`
      and the text output.
- [x] A value migration, a group file under any casing, and every other path `changeFileProblem`
      refuses still refuse the whole site, as story 657 has it.
- [x] The member types left out are named in the change's notes, in the approved line.
- [x] Tests: a site export with its own member type stages, with the member type named as left out
      and nothing written under the target's member types; a bundle with `schema/migrations/x.ts` is
      still refused. The first fails on 0.105.0.
- [x] `docs/release-notes.md` names it under the next release.

## Implementation notes

- `stageSite` (`packages/server/src/change-transfer.ts`) still holds each file to
  `changeFileProblem`; one whose problem is `MEMBER_TYPE_PLACE` (under `schema/member-types/`, or
  `components/member-types/` from before 0.94) is skipped instead of refusing the site, and named
  by the `name` its file gives (`fileName`, as the workspace marks name a file), else its file's
  name. Every other problem still refuses the whole site with `bad-path`.
- The answer carries `memberTypes` (sorted) beside `leftOut`, and a note with the approved line,
  staged or with `check`. The from-site route passes both through; `crombolo changes stage` lists
  `memberTypes` in `-o json` and prints the note as it prints every note.
- `unpackChange` (`remote-changes.ts`) is unchanged: a packed change carrying a member type is
  refused.
- Tests: `tests/site-staging.test.ts` (a checkout with two member types stages its dictionary,
  names both, and leaves nothing under the target's member types after the merge; fails on
  0.105.0. A packed change with one is refused. The story 657 test keeps the value migration and
  the group file), `tests/workspace-cli.test.ts` (`changes stage --dry-run`, text and `-o json`).
- Docs: `docs/changes.md` (a site bundle staged as a change), `docs/remote-protocol.md`, the
  release notes.
