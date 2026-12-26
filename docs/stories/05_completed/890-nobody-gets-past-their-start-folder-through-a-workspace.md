# 890 — Nobody gets past their start folder through a workspace

**Epic:** I — Hardening · **Priority:** must · **Size:** M · **Release:** 0.116.0
**Depends on:** —

## Story

As someone who looks after a site, I want a person's start folder and page permissions kept in a workspace as they are in Main, so
that sharing a workspace with them gives them nothing outside their own place.

## Context

Found while building `866`, 2026-12-26, and shown by a test. The Management API asks where an item is before it answers
(`authorize`, `packages/api-management/src/authorization.ts`), and looked only among Main's items. One made in a workspace wasn't
found, and an item not found is let through for the answer to be *not found*.

So a member of a workspace, limited to a folder, could open a page, a Library item or a media item another member made there outside
it, and a page on a branch their group may not read. A Library item they could also change, move, delete and roll back: moved into
their own folder, publishing the workspace took it. Pages and media were stopped by a second check when changed.

## Acceptance criteria

- [x] A test shows each first.
- [x] One place decides, for every operation on pages, Library items, media and blueprints that asks where an item is.
- [x] An item is judged by where it is in the workspace the request names, its own copy there first. A change is judged by where it is in
      Main too.
- [x] A page's own permissions are kept as start folders are, and those of the pages beneath it where a whole branch is acted on.
- [x] A Library item is checked again when it is written, as a page and media are, so the command line and MCP are held too.
- [x] An item in neither place is still *not found*, and so is one in a workspace the person is not in.
- [x] Someone working inside their folder in a workspace can do all they could, with what they have just made there too.
- [x] The other places that ask where an item is are looked at, and this story says which held.
- [x] No new command. Tests on SQLite and Postgres, and release notes under `### Security`.

## Implementation

- **One place says where an item is:** `nodePlaces` (`packages/data/src/node-places.ts`), in Main or as a workspace has moved it.
  `createNodeLookup` answers from it for either, and `pagesBelow` gives a branch the same way.
- **`authorize` decides,** for every rule of the four tables. `NodeLookup.inWorkspace` gives it the workspace a request is answered in:
  only for an operation done there, and only for someone who may ask, by the same test as the router's scope (`admitted`). Anyone else is
  judged by Main alone, so the answer stays *not found*.
- **Written again:** the operations of pages, media and Library items check both places. The Library's looked only at Main's.
- **A Library item is deleted in the workspace.** `DeleteElementById` was in neither list of operations, so it was done in Main whatever
  the workspace. It is now a workspace's, as a page's is.
- **From Main, what a workspace made is not there** to delete, bin, roll back or keep a version of (`#madeElsewhere`,
  `DocumentRepository`). A sweep of every operation, as someone outside the workspace, found those four let through for Library items.

**Who else asks where an item is:**

| Where | Before | Now |
| --- | --- | --- |
| The Management API, all four kinds | did not hold | held |
| Library operations, for the command line, MCP and a site's code | did not hold | held |
| What a command finds by path or key in a workspace (`reach.ts`) | did not hold: anything made there was found | held |
| *History* tab and `content history`: pages | held to start folders, not to whether the page may be read | held to both |
| *History* tab and `content history`: Library items | did not hold, in Main too | held |
| *History* tab: media; a picture's file (`866`) | held for what was made there, not for what was moved | held |
| Previews and preview links, Page tools | Main's place was enough, wherever the workspace had moved it | held |
| Comments (`page-comments.ts`) | the same | held |
| A site's own code, in a workspace's action (`site-content.ts`) | the same, and a page made there was not found | held, and found |
| `content-notifications.ts`, `group-page-access.ts`, `analytics.ts` | held: Main's pages alone | not changed |
| `remote.ts`, `ports.ts`, `people.ts` | held: the start folders and pages a group names, which are Main's | not changed |
| `translation.ts` | held: pages are named and read in Main | not changed |
| Publishing a workspace (`mergeRefusals`) | held, by where each item now is: one already moved in passed | not changed: it can't be moved in now |

**Choices:**

- An approver looking round a workspace is held to their start folders there too, as they were for Main's items.
- An item the workspace is to delete is judged by where it was, so that whoever deleted it can bring it back.

**Not covered:**

- A workspace's *Changes* lists everything in it to its members, with values, wherever each is. To someone looking round who is not a
  member it leaves out pages they may not read, but not media or Library items. By reading, not tested.
- A version a workspace saved of a page Main has can be read, and restored in Main, by someone not in the workspace who may do so with
  the page, given the version's number. Shown by a test that is not kept; it is not about start folders.
