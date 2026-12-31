# 1169 — A command a site doesn't offer says so, and not that the site is too old

**Epic:** P — The command line · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** —

## Story

As a developer working on a hosted site, I want to be told when it doesn't offer a command, so that I don't upgrade it for nothing.

## Context

Asked for on 2026-12-31 by people who host Crombolo. *This site needs a newer crombolo for this command* is said whenever a site's discovery lacks the capability, with the advice to upgrade it. A host can leave a capability out on purpose on the newest release.

**Checked against the code,** 2026-12-31, read and not run.

- **The premise holds, and there is far more of it.** The words are in 73 lines of 44 files under `packages/cli/src`, not five files. Most have an ending of their own, such as *to delete a language* or *for its webhooks*. 25 test files have the words too.
- **Not every one is about a capability.** Some are about one flag or one part of an answer (`media-library.ts` for `--set`, `inspect.ts`).
- **A site leaves capabilities out for reasons of its own** (`remote.ts`, `discovery`): the level of `CROMBOLO_REMOTE_ACCESS`, workspaces or approvals turned off, no middleware switch, or a host's choice. Only `hosted-schema.ts` and a few of `remote-apply.ts` say so.
- **A site doesn't say its release.** Discovery has the protocol's version, the package formats and the capabilities. So “a site at that release or later”, as the first version of this doc had it, can't be told directly.

## What it waits for

Nothing. `1172` takes out the oldest of these branches, so if both are built in one release, `1172` goes first.

## To decide

**How the command knows whether the site is older.**

| | Means for a person | For | Against |
|---|---|---|---|
| **A, from the capabilities it does list** (recommended) | A site that lists something first offered in 0.117.0 is at 0.117.0 or later. So a missing command of 0.115.0 is one it doesn't offer. Where that doesn't settle it, both are said: *This site doesn't offer this command, or needs crombolo 0.118.0 for it* | Works with every site there is now. Nothing new is told to strangers | For a release or two, the newest commands get the longer sentence |
| **B, discovery names the release** | Always exact, from this release on | Simple to build | Anyone who asks learns the site's version. Sites older than this don't say it, so A's sentence is needed as well |

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

Each step is a commit, with its failing test first.

1. **One list,** `packages/cli/src/remote/capabilities.ts`: each capability the command line asks for, the release that first offered it, and what it is for, in the words of *This site doesn't offer …*. The releases are read from the git history of `discovery`, not from memory. Anything from 0.116.0 or before is written as that, if `1172` is in.
2. **`whyNotOffered(capability, offered)`,** pure, with a table of cases. `atLeast(offered)` is the newest release that brought anything the site lists:

   | The site is at least | The command came in | Said |
   |---|---|---|
   | 0.117.0 | 0.115.0 | *This site doesn't offer this command.* No advice to upgrade |
   | 0.116.0 | 0.118.0 | *This site doesn't offer this command, or needs crombolo 0.118.0 for it.* |
   | Not known, as it lists nothing from the list | Any | As the second |

   Under A no site can be told for certain to be older, as it may leave out all that is new. The second sentence is true of both.
3. **One function makes the refusal,** `notOffered(site, capability)`, with the exit code and the code it has today, `refused`. What each file says after *Nothing was changed* and the like stays, as a second sentence.
4. **The 44 files,** in three commits: those that ask for a capability; those about a flag or a part of an answer, which give the same function the name of the flag; and the few that name a setting, whose advice stays as the hint: *If it is your site, look at CROMBOLO_REMOTE_ACCESS.*
5. **A guard test:** every capability asked for in `packages/cli/src` is in the list, every one discovery can offer is in it too, and the words *needs a newer crombolo* are nowhere but in the one file.

**What may break.** Scripts that look for the old words. The exit code and the `code` stay, which is what a script should read.

## Acceptance criteria

- [ ] A site that is known to be on a release that has the command, and doesn't offer it, is refused with *This site doesn't offer this command* and no advice to upgrade.
- [ ] Where it can't be told, both reasons are given, with the release the command came in.
- [ ] Every command that asks for a capability uses the one function, and a test holds them to it. The same test fails for a capability offered and not in the list.
- [ ] The exit codes and the `code` in `-o json` are as they were.
- [ ] A site with workspaces or approvals turned off isn't told to upgrade.
- [ ] No new command, no migration and no operation added, so nothing joins the pairs and sequences of `938`.
- [ ] `docs/development.md` says to add a new capability to the list with its release, and the release notes say what changed.

## Design

None. The two sentences are approved with the build.

## Size

M and not S, for the 44 files and the history of each capability.
