# 1296 — A change names a definition file by its place in the site, wherever the site keeps it

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who hosts a site with its schema in a store of its own, I want a change to name each definition file as `schema/…` or `components/…`, so that the change can be undone and read by another site.

## Context

Reported on 2027-01-01 by people who host Crombolo, seen on 0.117.1 on a deployed site with `CROMBOLO_SCHEMA_S3_BUCKET` set, and read the same in the code since.

Making a member type, and importing one, recorded the change's file as `crombolo-schema/member-types/<name>.type.ts`. Taking that change to another site was refused with "it is not a change this site can read: Its file … is outside what a change carries", where a rightly named one is refused as a member type, the site's own setting.

**Cause, by reading.** With a schema store, `schemaDir` is the cache folder, `<temp>/crombolo-schema` by default (`CROMBOLO_SCHEMA_CACHE_DIR`). A file is named by its place beside `schemaDir`'s parent, so the cache folder's own name goes into the change:

- `fileOf` and the `inSite` of the folder moves in `packages/server/src/adapters/schema-files.ts`, and `definitionWrites` there;
- `packages/server/src/definition-source.ts`, twice (a workflow's *Source* tab);
- `packages/server/src/approvals-api.ts`, once.

`recorded()` in `schema-files.ts` names both roots properly (`components`, `schema`), which is why a move comes out right and a making, an edit or an import does not. By the same reading a file under a components folder that is not beside `schemaDir` (`CROMBOLO_COMPONENTS_DIR`) is named with `../`. That one has not been seen.

**Not yet looked at:** what an undo does with such a change, and what else matches on `schema/` and so misses it (the words of the changes list, a scheduled workspace's file in the way).

## Plan

1. A failing test with `schemaDir` named something other than `schema`, and with the components folder elsewhere: each act below, and the file its change names.
2. One function names a definition file by its root (`schema/…`, `components/…`), as `recorded()` does, and every place above uses it.
3. A change recorded with the wrong name is read as the right one where it is read (undo, export, the changes list), or an upgrade step mends the rows. The story says which, and why.
4. The undo of such a change, before and after, is tried.

## Acceptance criteria

- [ ] With a schema store, and with components in a folder elsewhere, every file an edit in Main or a workspace's publish records is named `schema/…` or `components/…`: for making, editing, importing, moving and deleting a type, a data type and a member type, and for a workflow saved from its *Source* tab.
- [ ] A change recorded before with the wrong name can be undone, and is read by another site as the same change rightly named would be.
- [ ] A test runs with `schemaDir` named something other than `schema`, and one with the components folder not beside it.
- [ ] No command is added: the story changes what existing changes name. The pairs of `938` gain nothing, as no operation is added or changed in what it does.
- [ ] The release notes say in which releases it was so, and what a host sees in a change made before the upgrade.
