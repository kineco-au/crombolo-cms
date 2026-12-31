# 1239 — A workspace’s code isn’t saved while editing is paused

**Epic:** T — Types and templates · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As somebody who puts a backup back, I want a template saved in a workspace meanwhile to be refused, so that nobody is told their work is saved and then loses it.

## Context

Found on 2026-12-31 as the test of `1028` was put right. It goes through every operation of `938` with editing paused, and tried `delete the template` (`1205`) on a type that has none. On one that has, a workspace's template was deleted during the pause.

A request is asked whether editing is paused as it gets the lock on the schema, pages, media or the Library (`asEdit`, `1028`). Main's files are written under the schema's lock (`recordingFilePort`). A workspace's were written under none, so nothing asked.

## Acceptance criteria

- [x] A test shows it first, committed failing, for everything the Management API writes of a workspace's code and words.
- [x] A template isn't saved or deleted in a workspace while editing is paused, nor a component, stylesheet, script or dictionary item. The answer says why, as in Main.
- [x] Whatever else writes a workspace's files is mended or named here.
- [x] No new `crombolo` command. The docs and release notes have it, with tests on SQLite and Postgres.

## Implementation

**What the failing tests showed** (`tests/writes-while-paused.test.ts`, by the Management API). In Main all 19 were refused. In a workspace 18 weren't: a template saved and deleted; a component, stylesheet and script made, saved, renamed and deleted; a dictionary item made, saved, moved and deleted. A language was refused.

**What was mended,** each by the schema's lock, where Main's write of the same takes it:

| What | Where |
| --- | --- |
| Templates, components, stylesheets, scripts | `createWorkspaceFilePort`, once for all of them |
| Dictionary items | `workspaceDictionaryPort`, in `ports.ts` |
| Settings files (SEO, synonyms, redirects, media access, an extension's) | `settingsPlace` |
| The order of middleware | `workspaceMiddlewareFiles` |
| The site's own code (`site-files`) | `carry` in `workspace-schema.ts` |

The last three were refused already, by the back office's own API as a request arrives. They were not tried apart. A pause that began between that and the write was missed, which the lock ends.

**No deadlock:** a chain that holds the lock and asks for it again goes on (`reentrant`, `packages/data/src/locks.ts`), as where a type is made with its template. Main's writes take it in the same places.

**Right already:** types, data types, folders of types and languages in a workspace, which take the lock.

**Left as they are**

- **Commands.** `crombolo components new`, `types update` and `seo set` with `--workspace` go ahead during a pause; tried. `1028` leaves out what a command does to types, so that an upgrade or a sync can work during one. **Decided by the maintainer, 2026-12-31:** all of them stay as they are, and none is refused. A wrong setting could keep the site from starting again, and has to be put right during the pause.
- **Dictionary words a translation brings back** (`translateWorkspaceDictionary`) are asked about as the request arrives and take no lock.
