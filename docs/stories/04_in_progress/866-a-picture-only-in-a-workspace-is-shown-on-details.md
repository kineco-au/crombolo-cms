# 866 — A picture that is only in a workspace is shown on its Details

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.116.0
**Depends on:** —

## Story

As someone who adds a picture in a workspace, I want to see it on its own screen, so that I can check it before it is published.

## Context

Seen while building `846`. A picture uploaded in a workspace and not yet in Main shows an empty frame on *Details*.

**The cause,** read in the code: `/media/…` serves a file that only a workspace names on that workspace's own site alone
(`serveMedia`, story `390`). Anywhere else it is a 404, so that nobody can guess at what isn't published. The back office asks for
the picture at that same address.

**How:** as an earlier version's file is served (`846`): to someone signed in to the back office who may open that item in the
workspace that has it, kept by no cache, and still a 404 to everyone else.

## Acceptance criteria

- [x] On *Details*, a picture that is only in the workspace is shown, with its focal point and crops, and one replaced there shows the
      workspace's file.
- [x] The same for each language's file, and in the media list and the picker.
- [x] To visitors, to members and to someone who may not open that item, it is still a 404, its crops too.
- [ ] A browser test opens one. No command: it is what a screen shows.
- [x] Release notes say so.

## Implementation

- **Serving:** `openedInWorkspace` in `server.ts`, asked by `serveMedia` only for a file nothing in Main names. The workspace is
  judged by the scope the item's own *Details* are read through (its members, and its approvers while it is sent), the item by
  the Media section, *See media* and the person's start folder. It is then `private, no-store` and never redirected.
- **Which file:** the one the item has there now, in any language, or one a staged change holds apart (`659`).
- **Lists and pickers** asked for Main's address of a file even in a workspace. `GetMediaUrls` and `GetImagingResizeUrls` now take
  the workspace, and `MediaListingRepository` lists what it made, which the folder view left out.
- **Choices:** an administrator, or an editor a workspace is shown to, who isn't in it gets a 404, as they do for the item.
- **Gaps:** a file in a page's own upload field, only in a workspace, is still a 404 in the back office. Filtering or sorting the
  media list goes by Main's name for an item renamed in the workspace, and the picker's search finds Main's items alone.
- **Not seen yet:** the browser test (`tests/browser/workspace-media.browser.ts`) runs in CI.
