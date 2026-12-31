# 1180 — The schema store goes

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1097, 1099, 1157, 1188

## Story

As an operator, I want one way for servers to get types and files, so that there is no second store to set up and keep right.

## Context

Item 9 of [`docs/proposals/less-to-keep-in-step.md`](../../proposals/less-to-keep-in-step.md). The schema store (`schemaStore` in a site's config, from `s3SchemaStore` or `azureSchemaStore`, `docs/schema-at-runtime.md`) keeps `schema/` in S3 or Azure. Each server copies it to its disk at start, and every write is copied back. Setting one lets the back office change types in production and turns off installing packages on the running site. Types have moved to `components/`, which it doesn't carry, and since `1066` servers get both from the database. Faults: `106`, `1000`, `1005`, `1008`.

After `1097`, `1099` and `1157`, which make the database's copy the one every server has before it draws.

**What it must not lose.** The store is also what keeps a change of types across a redeploy, where a container's disk is lost. It can go only if a new server with an empty disk has every file from the database alone. `1066` did that for a running server that hears of a publish; a start from nothing was not confirmed when this was written. If it doesn't hold after `1157`, this story is not built.

All of it was read in the 0.117.0 code and not run, so the first step is to hold what is said here with a test or a count, and to correct this doc where it is wrong.

## To decide

**It is in the supported API.** `schemaStore`, `s3SchemaStore` and `azureSchemaStore` are exported for whoever runs sites, so taking them away is a change to the contract.

| | Means | For | Against |
|---|---|---|---|
| **A, ignored with a notice, removed a release later** | A site that sets it starts and is told | Nobody's site stops; the code still goes now | The name stays in the docs for a release |
| **B, kept** | The store stays | Nothing changes for whoever uses it | It carries `schema/` only, so it is already half of what a server needs |
| **C, removed at once** | A site that sets it is refused at start | Simplest | Breaks an upgrade for no gain over A |

I recommend A. The maintainer chooses before the build.

## Plan

An outline. It is planned in full before it is built.

1. **First, and before anything is taken out:** a server started on an empty disk, with no store, has the types, components and files of every publish, a restore and an import among them, on SQLite and Postgres. Then that a site with the store set and one without end the same on several servers.
2. The setting is read and ignored for a release, with a line at start saying so, then goes (as decided above).
3. The store's code, its tests and its docs go. `crombolo doctor` says the setting has no effect.

## Acceptance criteria

- [ ] A server started on an empty disk with the store unset has every publish's types, components and files, and what a redeploy kept with the store it keeps without.
- [ ] Several servers have a publish's types and files with the store unset, tried on SQLite and Postgres with S3 media.
- [ ] A site with the setting starts, and is told once that it does nothing.
- [ ] The settings list, the docs and `bun run generate` no longer offer it, as decided.
- [ ] The lines taken out are counted here.
- [ ] No new command and no operation added.
- [ ] Release notes, with what people would notice.
