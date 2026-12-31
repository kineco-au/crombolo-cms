# 1232 — Who may see a page is kept with the page

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1088, 1119, 1123

## Story

As someone who looks after a site, I want who may see a page to be part of the page, so that it is copied, moved, binned, undone, approved and sent to another site as the page's words are, with no rule written for each.

## Context

Asked for by the maintainer, 2026-12-31, as one of the Umbraco features that Crombolo carries in a harder shape than it needs.

**Today the rule is kept apart from the page.** `public_access` and `public_access_rule` (migration 014) are Umbraco's `umbracoAccess` tables: an entry for each protected page, naming its sign-in and no-access pages, with the member groups and members let in. The nearest protected page above governs.

Story `460` made a rule part of its page for the people who use it: set in a workspace it is the workspace's until the publish, and it goes to another site with the page's change. But it is still stored apart from the page's versions. So each thing that can happen to a page has had to say, by itself, what happens to its rule:

- a copy (`1010`, `packages/data/src/repositories/rule-of-copy.ts`), a blueprint and a page made from one;
- a move out from under a rule, the recycle bin and a restore;
- an import, a change from another site and a linked workspace;
- an undo, a member group renamed (`renameGroups`), and a sign-in page deleted.

`packages/data/src/repositories/public-access.ts` is 530 lines, and the handlers, adapters and rules beside it about 500 more. Each of those cases is a place where a page can end up open to more people than was meant.

**What is proposed.** The rule is a value of the page, kept in its versions as a field is, and the same in every language:

- the history shows it, and an undo puts it back;
- a copy has it, and a change, an import and a linked workspace carry and compare it as they do a field;
- an approval covers it, and the publish says that it changes.

What visitors get doesn't change: the nearest protected page above still governs, a protected page is still answered with its sign-in or no-access page at its own address, and the *Public access* dialog and permission stay.

Read in the 0.118.0 code and not run. The first step lists every place that reads or writes a rule today, and corrects this doc where it is wrong.

## To decide

**1. Media.** Whether a media item's own rule is kept the same way in this story, or in one after it. To be read first: how a media item's rule is stored today.

**2. A page that inherits.** A page under a protected one has no value of its own today. Either it stays so, and a move changes who may see it (as now), or the rule is written onto each page at the upgrade. I recommend it stays so.

**3. What a site of an earlier release is sent.** A change to or from 0.118.0 carries the rule in its own part of the bundle. Read both for a release, or refuse with the reason.

The maintainer chooses each before the build.

## Plan

An outline. It is planned in full before it is built.

1. **The list first:** every reader and writer of a rule, each with the case it serves, and a test for each case that has none. These tests pass before and after.
2. The rule is a value in a page's version, in Main and in a workspace, read through one function (with `1088`).
3. A migration writes each rule into its page's published version and each workspace's copy. The old tables are left unread for a release, then dropped.
4. Each of the cases above loses its own rule, one at a time, with its tests unchanged.
5. A change, an import and a linked workspace carry it as a field, as decided in 3.
6. The docs (`docs/permissions.md`, `docs/operations.md`, `docs/changes.md`).

## Acceptance criteria

- [ ] Every case in the list of step 1 has a test that passed before the change and passes after, on SQLite and Postgres.
- [ ] A site upgraded from 0.118.0 lets in and keeps out the same people on every page, protected ones in a workspace, in the bin and in a blueprint among them.
- [ ] A rule changed in a workspace is in the page's history, is asked about at the publish, and is put back by an undo.
- [ ] A copy, a move, the bin, a restore, an import, a change from another site and a linked workspace keep the rule with no code of their own for it, and a guard test fails where one is added.
- [ ] `crombolo content access show`, `set` and `clear` work as before, with `--workspace`; no command is added.
- [ ] The pairs and sequences of `938` set, change and remove a rule beside each other operation on a page.
- [ ] The release notes have it under `### Security` where it closes a way a page could open, with the migrations listed.
