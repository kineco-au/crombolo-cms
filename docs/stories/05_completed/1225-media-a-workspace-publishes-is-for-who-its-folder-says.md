# 1225 — Media a workspace publishes is for who its folder says

**Epic:** I — Hardening · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1126

## Story

As someone who keeps a media folder for some people only, I want a file published into it from a workspace to be for those people, as a file uploaded straight into it is, so that the way a file arrives doesn't open it.

## Context

Found 2026-12-31 while `1126` was built, shown on SQLite and read in 0.117.0's code. A media folder can say who may see and change new files in it. That setting was given only to a file uploaded straight into Main (`access.stampNew`, called from `media-operations.ts` alone). A file made in a workspace was published with nothing of its own, so it took what the folder itself is open to, which can be wider. In 0.118.0 the back office uploads through a workspace, so this would have been the ordinary way.

**Decided by the maintainer, 2026-12-31:**

1. A workspace's own address, reached by a share link alone, doesn't serve a file not yet published that its folder's setting would close to the public.
2. Media in a change from another site has the setting it has on the sending site. A change from a 0.117.x site says none, and its media is taken as an upload here.

## Implementation

- A media item a workspace made gets its folder's setting for new files as it is published, with its maker as who made it. A setting made on the item in the workspace is kept.
- A link holder's new files are asked of the media settings as the publish will leave them: Main's as they are now, with the workspace's changes over them. The back office in a workspace shows a folder's settings the same way.
- A change, a workspace sent to another site and `changes/since` say the own setting of each media item they leave standing (`mediaAccess` on the page). An item already on the receiving site takes nothing from it; a change to its setting travels in `settings/media-access.jsonl`, as before. A group the receiving site lacks is named in a note.
- Who made an item isn't carried: "only who made it" means nobody there until someone is set.

## Acceptance criteria

- [x] A file published from a workspace into a folder with a setting for new files has that setting: `tests/media-published-into-a-folder.test.ts`.
- [x] A share link alone isn't served a new file its folder would close, with a folder closed in Main since the workspace began and one closed only here: `tests/media-seen-by-link.test.ts`, SQLite and Postgres.
- [x] A media item's own setting travels in a change, a linked workspace and `changes/since`, and a change without it is taken as before: `tests/change-media-settings.test.ts`, SQLite and Postgres.
- [x] No command and no operation is added: `crombolo media access show` and `set` are as they were, and the pairs and sequences of `938` are unchanged.
- [x] The release notes have it under `### Security`, with what to do about files published before the upgrade.
