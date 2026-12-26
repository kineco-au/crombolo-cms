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

- [ ] A test shows each first.
- [ ] One place decides, for every operation on pages, Library items, media and blueprints that asks where an item is.
- [ ] An item is judged by where it is in the workspace the request names, its own copy there first. A change is judged by where it is in
      Main too.
- [ ] A page's own permissions are kept as start folders are, and those of the pages beneath it where a whole branch is acted on.
- [ ] A Library item is checked again when it is written, as a page and media are, so the command line and MCP are held too.
- [ ] An item in neither place is still *not found*, and so is one in a workspace the person is not in.
- [ ] Someone working inside their folder in a workspace can do all they could, with what they have just made there too.
- [ ] The other places that ask where an item is are looked at, and this story says which held.
- [ ] No new command. Tests on SQLite and Postgres, and release notes under `### Security`.
