# 1180 — The schema store goes

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1097, 1099, 1157, 1188

## Story

As an operator, I want one way for servers to get types and files, so that there is no second store to set up and keep right.

## Context

Item 9 of [`docs/proposals/less-to-keep-in-step.md`](../../proposals/less-to-keep-in-step.md). The schema store (`schemaStore` in a site's config, from `s3SchemaStore` or `azureSchemaStore`, `docs/schema-at-runtime.md`) keeps `schema/` in S3 or Azure. Each server copies it to `schemaCacheDir` at a start, and every write is copied back. Types have moved to `components/`, which it doesn't carry, and since `1066` running servers get both from the database. Faults: `106`, `1000`, `1005`, `1008`.

**Checked against the code,** 2026-12-31, read and not run.

- **It holds.** The store carries the `.ts` files of `schema/` and nothing else (`schema-store.ts`).
- **Setting a store does two more things,** by its being there (`config.ts`): it turns `schemaWritable` on, so that types can be changed in production, and `runtimeInstalls` off, so that no package is installed on a running site. The first version of this doc said to read the setting and ignore it. That alone would turn both the other way round on a site that is upgraded, in silence.
- **There is no `crombolo doctor`,** which the first version named. `crombolo upgrade check` says it before the upgrade, and the start says it after.
- **A start on an empty disk isn't covered.** `bootSchema` takes the database's types where there is no `schema/` folder, but nothing brings the folder's files, and the list may then record them as missing. `1157`'s step 2 is what settles it.
- **The store can be ahead of the image.** A site whose image has old types and whose store has new ones starts on the new ones today. Without the store it starts on the image's, which are older than the database's. A server like that follows only a version that a running server raised (`followRaised`), and is read-only otherwise. So this must work before the store goes.

**What uses it:** `core.ts`, `schema.ts` (`importSchema`), `server.ts`, `workspace-schema.ts`, `import-finish.ts`, `bundle-install.ts`, `bundle-sections.ts`, `extension-root.ts`, `remote.ts`, `revert-import.ts`, `site-schema.ts`, `schema-transfer.ts`, `publish-journal.ts` and the `store` step of `main-files.ts`; and four files of the command line. The exports are in `packages/crombolo/src/index.ts` and `host.ts`.

## What it waits for

`1097`, `1099`, `1157` and `1188`, as it says.

- **Firm:** what a site must do, the two settings that go with the store, what is said.
- **Waits:** all the rest waits for `1157`. **If its start on an empty disk doesn't hold, this story isn't built.** `1188` rewrites `configFrom`, so step 1 reads it again.

## To decide

**It is in the supported API.** `schemaStore`, `s3SchemaStore` and `azureSchemaStore` are exported for whoever runs sites, so taking them away is a change to the contract.

| | Means for a site with a store | For | Against |
|---|---|---|---|
| **A, ignored with a notice, removed a release later** (recommended) | It starts, is told once what to do, and works as before: types can still be changed there, and packages still aren't installed | Nobody's site stops, and the code goes now | The names stay for a release |
| **B, kept** | Nothing changes | Nothing to do | It carries `schema/` only, so it is already half of what a server needs |
| **C, refused at the start** | The site doesn't start until the setting is taken out | Simplest | Breaks an upgrade for no gain over A |

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

**What a site that uses the store must do**

1. Before the upgrade, run this release's `crombolo upgrade check`. It compares the store's files with what the database lists, and names each that differs. Where one differs, the site is first started once more on its present release, which takes the store's types into the database; a site that leaves the sync to a deploy step runs that step.
2. Upgrade. Nothing else has to be done for the site to start.
3. Before the release after, take `schemaStore` out of the config. If types are to go on being changed there, set `CROMBOLO_SCHEMA_WRITABLE=true`. If packages are still not to be installed, set `CROMBOLO_RUNTIME_INSTALLS=false`.
4. Delete the store's folder in the bucket when satisfied. Nothing of Crombolo's deletes it.

Each step is a commit, with its failing test first.

1. **Read again** `config.ts` once `1188` is in, and the start once `1157` is.
2. **Before anything is taken out,** a test with two servers: one started on an empty disk with no store has the types, components and files of every publish, of an import and of a restore, on SQLite and Postgres. The same for one started from an image older than the database. If either fails, stop here and say so.
3. **`upgrade check`** compares the store with the list, while the code that reads a store is still there, and says what to set.
4. **The setting is read and ignored.** `schemaStore` in a config is taken, its two effects stay, and the start says once: *The schema store is no longer used. Take schemaStore out of the site's config.* It is listed with the settings a release no longer reads, as `670` made them (`config.ts`). `s3SchemaStore` and `azureSchemaStore` stay as deprecated exports, so that a config still loads.
5. **The code goes:** `schema-store.ts`, its calls in the files above, `schemaCacheDir`, and the `store` step of `main-files`. A `main-files` note left by 0.118.0 with that step undone is finished by passing over it.
6. **Its tests go or change:** `schema-store` and `schema-store-import` go; `schema-import`, `type-moved-whole`, `type-refused-whole`, `publish-whole-or-nothing`, `site-replace` and `config-env` lose their cases with a store.
7. **A story for the release after** takes out the setting, its two effects and the two exports.

**What may break.** Types that are only in the store: written there by hand, or by a server that stopped before it told the database. Step 3 is there to find them. While servers of both releases run, the older one reads the store at a start and the newer doesn't write to it; the older then follows the database, as it does today for a publish.

## Acceptance criteria

- [ ] A server started on an empty disk with no store has every publish's types, components and files, and so has one started from an older image. SQLite and Postgres.
- [ ] Two servers have a publish's types and files with the store unset, with the media in S3.
- [ ] A site with the setting starts, is told once, can still change types, and still installs no packages.
- [ ] `crombolo upgrade check` names each file that the store has and the database hasn't, or has otherwise, in words and with `-o json`.
- [ ] A config that sets `s3SchemaStore` still loads and type-checks, with the export marked as going.
- [ ] A note of 0.118.0 whose store step wasn't done is finished.
- [ ] The settings list and `bun run generate` no longer offer it. `docs/schema-at-runtime.md` says what took its place.
- [ ] The lines taken out are counted here.
- [ ] Nothing else changes for people: the other tests of types and publishing pass unchanged on both databases.
- [ ] No new command, no migration and no operation added, so nothing joins the pairs and sequences of `938`.
- [ ] Release notes, and upgrade notes with the four things a site does.

## Design

None.

## Size

M, as it says.
