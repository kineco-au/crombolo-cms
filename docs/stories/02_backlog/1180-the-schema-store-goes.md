# 1180 — The schema store goes

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1097, 1099, 1157

## Story

As an operator, I want one way for servers to get types and files, so that there is no second store to set up and keep right.

## Context

Item 9 of [`docs/proposals/less-to-keep-in-step.md`](../../proposals/less-to-keep-in-step.md). The schema store keeps `schema/` in S3 or Azure for other servers. Types have moved to `components/`, which it doesn't carry, and since `1066` servers get both from the database. Faults: `106`, `1000`, `1005`, `1008`.

After `1097`, `1099` and `1157`, which make the database's copy the one every server has before it draws.

All of it was read in the 0.117.0 code and not run, so the first step is to hold what is said here with a test or a count, and to correct this doc where it is wrong.

## To decide

**The setting is public.** Taking it away is a change to the contract.

| | Means | For | Against |
|---|---|---|---|
| **A, ignored with a notice, removed a release later** | A site that sets it starts and is told | Nobody's site stops; the code still goes now | The name stays in the docs for a release |
| **B, kept** | The store stays | Nothing changes for whoever uses it | It carries `schema/` only, so it is already half of what a server needs |
| **C, removed at once** | A site that sets it is refused at start | Simplest | Breaks an upgrade for no gain over A |

I recommend A. The maintainer chooses before the build.

## Plan

An outline. It is planned in full before it is built.

1. Show that a site with the store set and one without end the same on several servers, after `1157`.
2. The setting is read and ignored for a release, with a line at start saying so, then goes (as decided above).
3. The store's code, its tests and its docs go. `crombolo doctor` says the setting has no effect.

## Acceptance criteria

- [ ] Several servers have a publish's types and files with the store unset, tried on SQLite and Postgres with S3 media.
- [ ] A site with the setting starts, and is told once that it does nothing.
- [ ] The settings list, the docs and `bun run generate` no longer offer it, as decided.
- [ ] The lines taken out are counted here.
- [ ] No new command and no operation added.
- [ ] Release notes, with what people would notice.
