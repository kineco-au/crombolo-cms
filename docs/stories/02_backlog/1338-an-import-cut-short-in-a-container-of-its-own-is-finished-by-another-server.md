# 1338 — An import cut short in a container of its own is finished by another server

**Epic:** K — Moving content · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1284, 1295, 1322

## Story

As someone who hosts Crombolo and runs imports in a container of their own, I want another of the site's servers to finish an import whose container was killed, so that nobody has to step in.

## Context

What an import has left to do is in its folder, `.crombolo/transfer/<id>` in the site's folder. Where the import runs in a container of its own, that folder goes with the container. The content is in, some of the files aren't, and the site says so until somebody imports the same bundle again or undoes the import (`1295`, `1322`).

This was way A of `1295`. The maintainer put it after 0.118.0 on 2027-01-01, as those two ways out were enough for that release.

## Plan

1. **A setting for where `.crombolo/transfer` is,** in `crombolo.config.ts` and as an environment variable, so that a host can put it on storage that every server of the site shares. Not set, it is where it is now.
2. **Any server of the site that sees the folder finishes the import,** and undoes one with its files.

## To be settled as it is planned

- **How long a server waits** before it takes up an import that another server began. Today it can be an hour, as nothing else tells a killed process on another machine from a slow one.
- **Whose folder the code goes into.** The server that finishes an import puts a site's code into its own folder only. Where the servers don't share `components/` and the rest, the others need it too.
- **Moving files between two storages isn't one step,** as it is within a folder: what a stop halfway through leaves, and who mends it.
- **Folders left in the old place** when the setting is first used.

## Acceptance criteria

- [ ] An import killed after its content is in, its container gone and the folder on shared storage: another server finishes it, files and media, and `crombolo health` no longer names it.
- [ ] The same for an undo of an import that is cut short.
- [ ] Two servers that see the folder at once: one finishes it.
- [ ] With the setting not set, everything is as before.
- [ ] A folder that can't be written to is said at the start and by `crombolo health`, in words.
- [ ] No new `crombolo` command, as nobody starts the finishing; `crombolo health` says what is left. No operation is added to the pairs and sequences of `938`.
- [ ] Tested on SQLite and Postgres. `docs/content-transfer.md`, the guide to hosting, the settings reference and the release notes say it.
