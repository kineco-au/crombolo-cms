# 816 — A page with public access can be deleted

**Epic:** D — Members and identity · **Priority:** must · **Size:** S · **Release:** 0.113.0
**Depends on:** —

## Story

As an editor, I want to delete a page that is restricted to members, so that I am not stopped by a
server error that says nothing of why.

## Context

Reproduced 2026-12-25: deleting a page that carries a public access rule fails with `FOREIGN KEY
constraint failed`, a 500. `public_access` refers to a page three times: the page itself, its sign-in page
and its no-access page. `deleteNodeRows` (`packages/data/src/repositories/documents.ts`) removes every
other row a page owns, but not these. Each of these failed the same way:

- the restricted page, its sign-in page or its no-access page, deleted from the tree;
- the restricted page or its sign-in page, deleted from the recycle bin.

By reading, so do emptying the bin, a branch with such a page in it and a workspace that deletes one: the
build confirms each first.

**Moving the sign-in page to the recycle bin works, and says nothing.** The restricted page stays private, but a
visitor gets "not found" in place of a way to sign in.

## Decided

Maintainer, 2026-12-25: **removing a page that another uses as its sign-in or no-access page is refused, saying
which pages use it,** until they are given another. The recycle bin is refused too. Not chosen: allowing it and
leaving the page private with no way in; removing the restriction, which makes the page public.

Taken as defaults, not asked:

- **A restricted page goes with its own rule,** without a question.
- **A branch that holds the restricted page and its sign-in page both** is removed whole: nothing is left using it.
- **Someone who may not open a page that uses it** is told that there is one, not its name.
- **A workspace** is refused as it removes the page, and again as it is published, if Main came to use it since.

Also defaults, from planning it (2026-12-25):

- **A restricted page in the recycle bin** does not stop its sign-in page being moved there; it does stop it being
  deleted for good, until the restricted page is deleted.
- **Restoring a restricted page** is refused while its sign-in or no-access page is in the bin.
- **Emptying the bin** removes both together. Where a page outside it uses one in it, nothing is emptied.
- **A selection** is one removal: both pages can go together.
- **Removing an extension, undoing an import and replacing the site's content** follow the same rule.

Not covered: unpublishing a sign-in page, which leaves visitors no way in too.

## Plan

1. **Reproduce each way of removing a page** as failing tests.
2. **The rule goes with its page** in `deleteNodeRows`, which every permanent delete passes, and the other servers are told.
3. **One check for the pages that use this one,** under the tree lock the removal takes, so a rule set at that moment is seen.
4. **Refused with it everywhere:** the tree, the bin, the API, the command line, the site's own code, and the callers that
   go to the repository directly (`extension-root.ts`, `site-replace.ts`, `revert.ts`).
5. **Workspaces:** the check counts the workspace's own rules (`workspace_document.access`), and is made again at the
   merge as a finding. The reverse too: Main removing a page a workspace's rule names, which `mergeWorkspace` throws on today.
6. **No new screen:** the refusal shows where delete errors do.

## Acceptance criteria

- [x] A page with a public access rule is deleted, with its rule: from the tree, from the recycle bin, by
      emptying it, within a branch, by publishing a workspace, and through the API.
- [x] A page used as another's sign-in or no-access page can be neither deleted nor moved to the recycle bin, and the
      refusal names the pages that use it, in the back office, the API and the command line.
- [x] A restricted page is not restored while its sign-in or no-access page is in the bin, and the refusal says so.
- [x] A bin holding a page that one outside it uses is not emptied, and nothing in it is removed.
- [x] A workspace whose rule names a page Main has since removed says so before it is published.
- [x] Removing an extension, undoing an import and replacing the site's content leave no page without its sign-in page.
- [x] `crombolo recycle-bin empty`, in a site's own folder, and `restore`, there and with `--profile`, give the same
      reasons.
- [x] No page becomes public because another was removed.
- [x] Other servers stop applying a deleted rule at once.
- [x] `crombolo content delete`, which moves a page to the recycle bin, in a site's own folder, does the same and gives
      the same reason.
- [x] Tests on SQLite and Postgres for each way of deleting: run on SQLite here, on Postgres by CI.
- [x] Release notes.

## Implementation

- **The check** is `packages/data/src/repositories/access-pages.ts`: a page in the tree needs its sign-in and no-access pages in
  the tree, one in the recycle bin needs them not deleted. `DocumentRepository` asks it by default in every removal, restore
  and move out of the bin, inside the tree lock. `docs/data-model.md` describes it.
- **The rule goes with its page** in `deleteNodeRows`, with an instruction to the other servers. Pages deleted together have their
  rules taken first, as a sign-in page may go before the page that uses it.
- **Refusals** are a 409 with the pages named. Someone who may not open one reads "another page".
- **Workspaces:** two findings that cannot be accepted, `access-page-used` and `access-page-gone`, in the preview and at the merge.
- **Undoing an import** is refused by its check, before anything is put back, `--force` or not.
- **Replacing the content** asks once the file's pages and rules are in, so the file may give a page another sign-in page.
- **Removing an extension** asks before anything of it goes. If a page comes to use one of its pages while it is being removed, its
  pages stay and the message says so.
- **Setting a rule** that names a page in the recycle bin is refused as one that is not there: it would leave no way in.
- **`crombolo recycle-bin empty`** deletes its pages as one, before the media: refused, it deletes neither.

Gaps:

- **`crombolo content delete` and `recycle-bin empty` have no `--profile`,** as none of content's commands that write has:
  two criteria named it by mistake, and were corrected as the story closed (2026-12-25, agreed by the maintainer). In a
  site's own folder both give the reasons; `recycle-bin restore --profile` does too, with the exit code of a conflict.
- **Two binned pages that are each other's sign-in page** cannot be restored one at a time, only as a selection.
- **An ordinary import** may still bring a rule naming a page in the recycle bin.
- **Not run:** Postgres, and the new test in `tests/browser/document-actions.browser.ts`.
