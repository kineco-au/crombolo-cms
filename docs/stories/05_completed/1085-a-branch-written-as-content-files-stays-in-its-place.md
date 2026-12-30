# 1085 — A branch written as content files stays in its place

**Epic:** D — Members and identity · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** 984

## Story

As a developer, I want to write one branch of the site as files, edit it and apply it, so that its text changes and its address doesn't.

## Context

Found by the integration test of approvals, 2026-12-30, as the stability branch was joined with main.

`crombolo content export --root /Home/Policies` writes the branch from the top of `content/pages`, and nothing in the files says what it was under. Since `984` an import puts a page where its file has it, so `site apply --resolve-all=take-bundle` moved the branch to the top level. A branch whose top page isn't allowed at the top level was refused, which it was before `984` as well.

## Acceptance criteria

- [x] A test shows each fault first, committed failing. — `tests/content-files-keep-place.test.ts`.
- [x] A branch applied again stays under the page it is under, straight to Main and in a workspace, the first time and after. — The first two tests there.
- [x] It is taken where its top page's type isn't allowed at the top level. — The third.
- [x] A page whose file is moved out of its parent's folder still moves, where the parent is one of the files. — The fourth.
- [x] The integration tests of approvals pass again: `workflows.integration.ts`, three of three, in the full integration run on SQLite (229 pass, 0 fail, 2026-12-30).
- [x] No operation is added, so nothing joins the pairs and sequences of 938.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes. — `docs/bundles.md`. The files are read before the database is asked, so the test runs the commands on SQLite; the import after it is `984`'s, tested on both.

## Implementation

`compile.ts` (`packages/server/src/seed`) asks what each item at the top of the files is under here. Where that isn't one of the files, it is the item's parent, as a site file has it; the check, the import and staging are as they were.
