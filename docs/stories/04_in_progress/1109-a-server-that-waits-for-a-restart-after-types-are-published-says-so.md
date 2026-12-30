# 1109 — A server that waits for a restart after types are published says so

**Epic:** T — Types and templates · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 1111

## Story

As a developer who published types from the command line, I want to be told the server needs a restart, so that I don’t wait for a site that says “Try again shortly” and never comes back.

## Context

Found on 2026-12-30 by the trial of `954`, which upgrades a site that has been lived in. Not new in 0.117.0.

After types are published from the command line beside a running server, that server takes no writes until it is restarted. That is meant. But it answers “Try again shortly” (`packages/server/src/staging-unavailable.ts`), and the command says nothing of a restart.

**Moved to 0.118.0 by the maintainer, 2026-12-30,** with the rest of what was not started, so that 0.117.0 goes out. Until it is fixed the release notes of 0.117.0 say what is known.

## Plan

**What is so today.** A version raised by a running server is noted (`Crombolo.SchemaRaised:`, `1066`) and the others take it up in seconds. One raised by `crombolo types sync` or an upgrade has no such note, so the server waits for a restart. Both are answered with `SERVER_BEHIND`, “Try again shortly”, or, for a direct write, with “writes are refused until it is upgraded” (`packages/data/src/schema-state.ts`).

**In order**

1. **One question,** `whyBehind(db, nodeState)` beside `followRaised`: `catching-up` where every version ahead was raised by a running server of a release this one can follow, `restart` otherwise. It changes nothing.
2. **One set of words** in `staging-unavailable.ts`: “This server has to be restarted to take the types that were published, so nothing was changed.” Used by `asStagingUnavailable`, `assertMayStage` in `workspace-schema.ts` and `mayNotWriteResponse`. The code stays `server-behind`, so an older command line still understands it, with `restart: true` beside it.
3. **Where it is seen:** `/health` gains `restart: true`; the “Servers” check in `adapters/health.ts` and `status.ts` name each such server. The back office shows it in the message a refused save gives, and gets no new banner.
4. **The command that causes it.** After `types sync` and every command that goes through `applySchema` has applied something, it looks at the servers seen in the last minute and waits up to seven seconds for each to report again. Those still at an older version are named: “Restart these servers: …”, and in `servers` in `-o json`. A development server takes its files up by itself, so it isn't named. With no server seen, the command waits for nothing.

`crombolo upgrade` names servers already, and uses the same sentence.

**What may break.** A command run beside a server ends up to seven seconds later. A deploy that syncs first and then replaces its servers is told of a restart it is about to do, which is right.

**Tests, failing first:** `tests/schema-raised.test.ts` for the two answers, `tests/definitions-on-every-server.test.ts` for the servers that follow, and a command-line test beside a running server, on both databases. `bun run generate`.

After `1111`, without which a command may be named as a server.

## Implementation

- **The question** is `whyBehind` in `packages/data/src/schema-state.ts`, beside `followRaised`, whose rules it goes by. `WriteRejectedError` carries the answer as `why`, and its own message is the one said, so whatever passes that on says the right thing: a refused save, publish, upload or staging, the command line and the back office.
- **`restart: true`** is beside a staging refused, in the answers of `mayNotWriteResponse` and in `/health`, a worker's too. A save refused by the Management API has the sentence in its `detail`, and no field.
- **`needsRestart` and `serversToRestart`** (`packages/server/src/servers-to-restart.ts`) are what `crombolo status`, the *Servers* check and the commands ask.
- **The commands** say it through `sayToRestart` (`packages/cli/src/support/types.ts`): `types sync`, `upgrade`, and each one that goes through `applySchema`, with `servers` in what they answer. `site deploy` raises a version and then refuses, so there it is in the refusal's details. `site push` and `site pull` name them where they raised this folder's version.

**Chosen on the way**

- **A command whose own files are older** than the database is no server, and nothing can be restarted. It keeps the message it had (`ofCommand` in its node's state).
- **`crombolo upgrade`** names the servers of an earlier release as before, to be replaced, and names here only those of this release.
- **`crombolo status` counts it as a problem,** so it exits with 20, as for a server of an earlier release.

**The red run** showed ten failures: neither `whyBehind` nor `why`, a save and a staging that said to try again shortly, no `restart` in `/health`, and a `types sync` that named nobody.

## Acceptance criteria

- [x] A test shows each fault first. — `tests/restart-said-cli.test.ts`, `schema-raised`, `definitions-on-every-server`, `staging-refused` and `publish-by-mains-version`, committed failing.
- [x] The command that leaves a running server waiting for a restart says so as it ends, naming the servers it found, in words and in `-o json`. — `restart-said-cli`, *types sync, a type changed, status and health each name it*.
- [x] A server waiting for a restart says that it is, to the back office and to the command line, and not to try again shortly. `crombolo health` and `crombolo status` say it too. — The same test, and `definitions-on-every-server` for a save.
- [x] A server that is only busy still says to try again shortly. — `schema-raised`, the refusal of one that is catching up.
- [x] Where `1066` lets a running server take the types without a restart, nothing is said of one. — `definitions-on-every-server`, and *one in development takes the files by itself, and is not named*.
- [x] No new `crombolo` command: it mends ones there are. No operation added, so nothing joins the pairs and sequences of `938`. — None of either.
- [x] Release notes. — *Hosting and upgrades*.
