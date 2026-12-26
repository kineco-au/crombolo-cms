# 861 — A language a workspace removes is said before it is published

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** to be decided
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

- [ ] A test shows it first: Main with two languages and no `schema/languages.ts`, and a workspace that removes one.
- [ ] Where Main has no languages file, the workspace is compared with the languages Main has.
- [ ] The removal is listed and has to be accepted as `842` has it: in the review, for an approver, at a scheduled publish and in a
      release.
- [ ] Adding or changing a language there is described rightly too, not as every language being added.
- [ ] `crombolo workspace publish` refuses it until it is accepted with `--accept`, and lists it in `-o json`. No new command.
- [ ] The docs say so, with tests on SQLite and Postgres and release notes.
