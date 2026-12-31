# 1177 — A command works the same in a folder and on a hosted site

**Epic:** P — The command line · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1120

## Story

As a developer, I want a command to take the same paths and flags and end with the same codes in my folder and with `--profile`, so that a script written against one works against the other.

## Context

Item 6 of [`docs/proposals/less-to-keep-in-step.md`](../../proposals/less-to-keep-in-step.md). Undo and history, the media library, members, users, jobs and the audit log have one implementation for the folder you are in and another for `--profile`: `undo.ts`, `media-library.ts`, `members.ts`, `users.ts`, `jobs.ts` and `audit.ts` in `packages/cli/src/support`, about 2,600 lines. Faults from the two differing: `863`, `864`, `944`.

**Read in the code 2026-12-31, nothing run, on the branch where `1120` is nearly done. The premise holds, and is smaller than it was.** `1120` gave `--workspace` to history, rollback and media on a hosted site, and took `--publish` and `--skip-approval` off `content rollback`. So the largest differences this doc had are gone, and the code for them is left over: `UndoSite.rollback` still takes `publish` and `skipApproval`, always false.

**It isn't two copies of the work.** Both halves call the same functions of `@crombolo/server` (`itemHistory`, `listMembers`, `changeUser`, `listJobs`…). What is written twice is the call: once straight, once as a request and a route. The differences are in what surrounds it:

| Commands | In a folder | With `--profile` | |
|---|---|---|---|
| `content history`, `compare`, `keep`, `rollback` | A page by path or uuid | By uuid only | Accident: `content update` and the like take a path on both |
| `recycle-bin restore --to` | A place by path or uuid | By uuid, and the answer names the place by its uuid | Accident |
| `content access show`, `set`, `clear` | A page by path or uuid | By uuid only | Accident |
| `recycle-bin restore` of a large folder of media | Waits, all in one | Goes to the background and is waited for | Meant |
| `recycle-bin list` where one bin may not be seen | The bins that may be | The same, by asking twice | The same answer |
| `media update` with a file and details | One change | Two requests, so two changes; where the file isn't there, or the second is refused, the first stays | Accident, and the worst of them |
| `media` with a language | Always | Refused by an older site | Meant |
| `members reset-password` by link | By this machine's settings | By the site's | Meant |
| `jobs list` | Never says that nothing runs the jobs | Warns that work is waiting | Accident: a folder can read it from the list of servers |
| `jobs drop` | Before the upgrade's steps are run (`751`) | On a running site | Meant |
| `users`: picture, handle, API clients | Always | Refused by an older site | Meant |
| `audit` | From a file read only | As a person | Meant |
| Exit codes | *usage* is 2; needs approval, blocked and covered are 8 | *usage* is 8; needs approval, blocked and covered are 6 for media | Accident: `1179`'s |

**Two patterns with one implementation are there:** `content-site.ts`, where an operation is a function of `@crombolo/server/content-commands`, called here or asked for by a table of routes; and `work-site.ts`, where a folder's site is started in this process and answers the protocol's own routes.

## What it waits for

`1120`, in progress. `1179` settles the exit codes; built after it, the last row above is gone. `1169` gives the words for what a site doesn't offer.

## To decide

**Naming a page by its path on a hosted site,** in history, rollback, access and where to restore.

| | Means | For | Against |
|---|---|---|---|
| **A, paths work on both** (recommended) | `crombolo content history /Home --profile staging` works. A site on an older release still asks for the uuid, saying it needs a newer crombolo | A script written for the folder works on the site, which is the story. It is how `content update` does it | The site answers a path in more routes, each asking whether the person may open what it finds |
| B, the uuid on both | A folder refuses a path too | One rule | Takes away what works today |
| C, as today | The difference is written in the help | Nothing to build | The story's first promise isn't kept |

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

The pattern is `content-site.ts`'s, for all six: it starts no server in the folder, says what can safely be asked twice, and its refusals are one already.

1. **One test runs both,** `tests/commands-both-ways.test.ts`: each command of the six families, in a folder and with `--profile`, for the same site and the same person, comparing `-o json`, the exit code and what changed. The accidents above fail. It is the list of what is left to do.
2. **`operations-site.ts`:** what `content-site.ts` has that isn't about content is lifted out: a table of operations, a table of routes, and `needs`. `content-site.ts` uses it, unchanged for people.
3. **Undo and history first:** `packages/server/src/content-commands/history.ts` has `history`, `compare`, `plan`, `rollback`, `keep`, `listBin` and `restore`, resolving a path as `updateContent` does. `remote-undo.ts` answers a path where it answered a uuid. `undo.ts` keeps what is said to people. The unused `publish` and `skipApproval` go from the command line; the route takes them until older command lines are no longer supported.
4. **Media:** `updateMedia` takes the file and the details in one request where the site offers it, in one transaction. With an older site it is still two, the file looked for before anything is sent.
5. **Members and access, then users, jobs and the audit log,** a commit each. `listJobs` reads whether anything runs the jobs from the list of servers.
6. **`tests/command.test.ts`** fails where a command's support file calls `hostedOrHere` with two implementations of its own. Those outside the six families are listed with why.

**What may break.** A path means whatever is there now, so a request asked again after a cut connection could reach another page: only a uuid is asked for twice, as `again` in `content-site.ts` has it. In a folder, a person signed in and nobody signed in differ; step 1 runs both.

## Acceptance criteria

- [ ] For each family, the output with `-o json` and the exit code are the same in a folder and with `--profile`, for the same site and person: one test runs both, and the accidents failed first.
- [ ] A page is named by its path or its uuid on both.
- [ ] `media update` with a file and details is one change, or nothing, on both.
- [ ] `jobs list` warns in a folder where nothing runs the jobs.
- [ ] What is meant to differ is in the table, and in the commands' help where a person would meet it.
- [ ] Each accident that people would notice is in the release notes under *Upgrading*.
- [ ] A site on the release before still answers these commands, or is told what it lacks (`1169`); an older command line still works with this site.
- [ ] The lines taken out are counted here.
- [ ] SQLite and Postgres for what writes: history, media, members and users.
- [ ] No new command and no operation added. The commands are in the pairs and sequences already.
- [ ] `bun run generate` is run, and `docs/remote-protocol.md` says what takes a path.

**Design.** None: nothing on a screen changes.

**Size:** L, right. Undo and history, with media, are an M that holds nearly all the accidents. If the release is short, members, users, jobs and the audit log can follow.
