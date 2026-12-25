# 816 — A page with public access can be deleted

**Epic:** D — Members and identity · **Priority:** must · **Size:** S · **Release:** 0.112.0
**Depends on:** —

## Story

As an editor, I want to delete a page that is restricted to members, so that I am not stopped by a
server error that says nothing of why.

## Context

Reproduced 2026-12-25: deleting a page that carries a public access rule fails with `FOREIGN KEY
constraint failed`, a 500. `public_access` refers to a page three times: the page itself, its sign-in page
and its no-access page. `deleteNodeRows` (`packages/data/src/repositories/documents.ts`) removes every
other row a page owns, but not these. By reading, the same holds for emptying the recycle bin, for a
branch with such a page in it, for a workspace that deletes one, and for deleting a sign-in or no-access
page; the build confirms each first.

## To decide

**Deleting a page another page uses to sign in.** Removing the rule with it, as Umbraco does, would make the
restricted page public without a word.

1. **Refuse (recommended):** say which pages use it, and change nothing until they name another.
2. **Remove the rule,** after asking: quicker, but a restricted page can become public by mistake.

## Acceptance criteria

- [ ] A page with a public access rule is deleted, with its rule: from the tree, from the recycle bin, by
      emptying it, within a branch, by publishing a workspace, and through the API.
- [ ] No page becomes public because another was deleted, unless whoever deletes it was told and agreed.
- [ ] Other servers stop applying a deleted rule at once.
- [ ] `crombolo content delete`, here and with `--profile`, does the same and gives the same reason.
- [ ] Tests on SQLite and Postgres for each way of deleting.
- [ ] Release notes.
