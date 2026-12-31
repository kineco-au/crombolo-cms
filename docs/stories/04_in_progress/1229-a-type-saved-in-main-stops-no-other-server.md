# 1229 — A type saved in Main stops no other server

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who runs a site on several servers, I want them all to go on taking changes when one of them starts again, so that nobody has to restart the rest because a type was saved the day before.

## Context

Found 2026-12-31 by the random stops, while `1097` was built. It is so in 0.117.0 too, and takes no crash.

Saving a page, media or member type in Main raises the version in the site's own files. The database's version follows when a server next starts. That start should say that it brings nothing new (`1066`), and didn't. So every other server refused each change with *This server has to be restarted to take the types that were published*, until it was restarted.

**Why.** A save keeps the hash of the files, with their new version in it, beside the database's older version. `sameDefinitions` in `packages/schema/src/sync.ts` took the hash with the older version in it, so the two were never the same.

## Plan

1. A test that fails: two servers, a type saved through one, which starts again, for each kind of definition.
2. The mend where the hash is read, not where it is written. `definitionsStand` (`bundle-install.ts`) compares the hash kept beside an import with that of a later state, to say whether the import can be undone. Written with the older version, it would differ after any such start.

No operation is added.

## Acceptance criteria

- [x] A page, media or member type saved in Main, or one put in a folder, and that server started again: the servers beside it go on taking changes, on a shared folder and on disks of their own. *(`tests/saved-then-started-again.test.ts`)*
- [x] Data types and languages raise no version, and are tried the same way. *(the same file; no version is raised for them)*
- [x] A state that an earlier release stored is read right, with nothing to do at the upgrade. *(the same file, and the table of cases)*
- [x] A server that files of a deployment have left behind still says that it has to be restarted. *(the same file, “newer files deployed after a save still need a restart”)*
- [x] `bun run test:stops` uses the same site again after a definition was made, and finds nothing of it. *(1,181 stops in five minutes on SQLite, nothing found)*
- [x] The tests fail before the change, on SQLite and Postgres; the release notes have it. *(six failed on SQLite before it; all pass on both since)*

## Implementation

- `newerByVersionAlone` (`packages/schema/src/version-alone.ts`) decides it, with its table of cases in `tests/saved-then-started-again.test.ts`. It takes the hash as a save keeps it, as an earlier release took it (`storedByEarlier`), and as it is where the version was raised by hand.
- **A workflow** isn't tried yet. In production, a server doesn't start again after one is saved from Settings, which is another fault and is being mended for 0.117.1. Once that is here, a workflow joins the kinds in `tests/saved-then-started-again.test.ts`.
- **0.117 beside 0.118.** A server of 0.117 doesn't follow a version that a later release raised, so it takes no changes from the first start of 0.118 until it is upgraded, as `docs/operations.md`, “Upgrading a site on several servers”, says of any upgrade. A server of 0.117 that starts again after a type was saved still has the fault, and stops those of 0.118 until they are restarted. It goes once all are upgraded.
