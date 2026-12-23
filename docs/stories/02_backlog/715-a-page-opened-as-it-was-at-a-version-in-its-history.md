# 715 — A page opened as it was at a version in its history

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** after 1.0
**Depends on:** 368, 592, 714

## Story

As an editor, I want to open a page as it was at a version in its history, so that I can see how it
looked then, not only which fields were different.

## Context

Asked by the maintainer, 2026-12-21. History (stories `592`, `714`) compares a version's fields and
restores it. To see an old version as a page, someone has to restore it as the draft and preview
that, replacing the draft to do it.

What is there to build on:

- `DocumentRepository.atVersion` reads a whole page as a version held it, which History compares and
  restores from. A save that cleanup removed holds nothing to read.
- The site renders one page's draft to a signed-in editor (`renderPreview` in `server.ts`), to a
  preview link (story `368`) and, through a preview token, to an app (story `053`). None of them
  takes a version.

**What it cannot show.** Versions are kept for each page, not for the whole site. The page's own
content is as it was; what it draws from elsewhere is as it is now: the site's code and design,
menus, other pages and Library items it shows, and media whose file was replaced. A picture since
deleted is missing.

## Decisions to take

1. **The rest of the page.** Everything outside the page's own content as it is now (recommended),
   or Library items and other pages it shows put back to that time too, which is much larger, and
   still could not put back the site's design.
2. **Where it opens.** The preview window, its bar naming the version's date (recommended), or inside
   the History tab beside the changes.
3. **A site shown by an app.** The app is asked for the version through its preview address and token
   (recommended, in this story or one after it), or the action is not offered there.
4. **Sharing it.** For the person signed in only, or also as a preview link for that version, as
   story `368` gives for a draft.

## To approve on the design board

- The action that opens a version, in History's panel and its wording.
- What the preview's bar says of the version shown.

## Acceptance criteria

- [ ] From History, a version, a merge included, opens as a page with the content it had then, in the
      language chosen, whether or not the page is published now.
- [ ] Opening it changes nothing: not the draft, not what is live, and no version is made.
- [ ] The page says which version it is and is never mistaken for the live page; it is not cached,
      not indexed and counted by no analytics, and a form on it stores no real entry.
- [ ] Only someone who may read the page may open a version of it, checked on every request; a
      version of another page, or of a workspace they may not see, is refused as not found.
- [ ] A property its type has since lost or changed does not break the page.
- [ ] A save removed by cleanup offers no such action.
- [ ] A `crombolo` command gives a short-lived link to a page at a version, here and with
      `--profile`, by the same rules.
- [ ] Tests on both databases, and a browser test from History to the page.
- [ ] `docs/rendering.md`, `docs/delivery-api.md` if an app takes it, `docs/remote-protocol.md`, the
      CLI reference and the release notes.
