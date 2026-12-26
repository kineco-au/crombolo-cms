# 861 — A language a workspace removes is said before it is published

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.116.0
**Depends on:** —

## Story

As whoever publishes a workspace, I want to be told that it takes a language away, so that I don't lose what is in that language
without having accepted it.

## Context

Found while building `842`. What a workspace takes away is listed, and has to be accepted, before it is published. A removed
language is found by comparing `schema/languages.ts` in the workspace with Main's (`languageItems` in
`packages/schema/src/describe-changes.ts`). Where Main has no such file, as on a site whose languages were only ever set in
the back office, there is nothing to compare with and the removal isn't listed. Read in the code, not run.

**How:** with no file in Main, what is compared is the file Main's own languages would be written as, which a workspace's
languages already read (`languagesFileOf`). `describeWrites` in `workspace-schema.ts` is the one place it goes in.

## Acceptance criteria

- [x] A test shows it first: Main with two languages and no `schema/languages.ts`, and a workspace that removes one.
- [x] Where Main has no languages file, the workspace is compared with the languages Main has.
- [x] The removal is listed and has to be accepted as `842` has it: in the review, for an approver, at a scheduled publish and in a
      release.
- [x] Adding or changing a language there is described rightly too, not as every language being added.
- [x] `crombolo workspace publish` refuses it until it is accepted with `--accept`, and lists it in `-o json`. No new command.
- [x] The docs say so, with tests on SQLite and Postgres and release notes.

## Implementation

How it works is in [`workspaces.md`](../../workspaces.md#languages-the-dictionary-blueprints-and-forms-story-392).

- **Built:** `describeWrites` (`workspace-schema.ts`) reads Main's languages from the database where Main has no
  `schema/languages.ts`, as the file they would be written as (`mainLanguagesFile`, `adapters/workspace-languages.ts`). The
  review, an approval, a scheduled publish, a release and the command line all read that one plan.
- **`crombolo workspace publish` accepts it with `--accept-lossy`,** the flag it has for what a workspace takes away. Its
  `--accept` takes only `scheduled`; `--accept <item>` is on `crombolo approvals approve`.
- **As `842` has it,** a language nothing is held in is listed and needs no acceptance.
- **Tests:** `workspace-languages-unfiled.test.ts` and `workspace-languages-unfiled-cli.test.ts`.
- **Found, not changed:** publishing a workspace that removes a language takes it out of `schema/languages.ts` and leaves it in
  Main's database with all its values, with or without a file before. The sync adds and changes languages and never removes
  one (`upsertAll`), while the item to accept says "Its values go with it."
