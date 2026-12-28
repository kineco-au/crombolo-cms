# 955 — An undo never opens what was for members only

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who keeps pages for members, I want an undo never to publish their text to everybody, so that putting something back doesn’t give it away.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

A publish takes the access rule off a page and replaces its text. Later the rule’s sign-in page and no-access page are both deleted for good. Undoing the publish puts the members-only text back
live, the rule can’t be put back as it names pages that are gone, and the loop passes over it unsaid (`access.put` in `packages/transfer/src/revert.ts`). `accessLeft` refuses the undo where one of the two pages is
gone, and leaves the rule out of what it looks at where both are.

**Decided while writing this:** it is refused with both gone as with one, naming the page. Undoing the deletion of the two pages first is the way on.

## Acceptance criteria

- [x] A test shows each fault first, committed failing. `tests/undo-never-opens.test.ts`: 17 of its 19 failed.
- [x] An undo whose access rule can’t be put back is refused, saying which page and why, in the back office, by `crombolo revert` and by `site revert`, before anything is written. The commands are tried in
  `tests/undo-never-opens-cli.test.ts`, in a site’s folder and with `--profile`.
- [x] It goes through once the sign-in and no-access pages are back. The same tests.
- [x] Any other rule that is left as it was is named in the preview and the answer: `left`, and `rulesLeft` from `site revert`.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing test showed.** The fault in the story holds, for the undo, for `site revert` and in a workspace. So do these, each of which put the text back live with nothing said:

- the change only took the rule off, and both its pages are gone;
- the same publish took the rule off and deleted the sign-in and no-access pages: its undo made them again after the rule had been passed over (in Main only);
- the rule stood on a page above and was taken off since, or a page above was moved out from under it since;
- the page was taken down, and the rule above it taken off after;
- a media file replaced, and its folder’s rule taken off since;
- an import that took a media item’s rule off: its revert left it off;
- a revert set a time to publish again on a page whose rule above had gone.

**How it is decided.** `checkRevert` (`packages/transfer/src/revert.ts`), which every way of undoing goes through, asks two things:

- `accessLeft` no longer leaves out a rule whose two pages are both gone, but for a page coming out of the recycle bin, which is a draft then (`931`). What the undo itself makes again counts as there
  (`RevertOptions.beside.madeAgain`), and its rule is put back after it (`putRulesLater`).
- `openedBy` (`packages/data/src/repositories/limits-opened.ts`) compares who could see each item before the change with who could once it is undone.

Putting a rule back never passes over one silently: it throws where the check should have refused. An import keeps `media-access/<key>` for each media item whose access it sets, and a renamed member group is renamed in it.

**Choices.** It is as strict as `931`: a rule that now lets in *another* group refuses it, not only one gone. The looser choice is to refuse only what everybody could see. An undo in a workspace is refused at once, not when the
workspace is published.
