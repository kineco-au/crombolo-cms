# 1179 — A refusal is written one way

**Epic:** P — The command line · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1091, 1187

## Story

As a developer, I want a refusal to have the same form and exit code wherever it comes from, so that my scripts can tell *refused* from *try again*.

## Context

Item 8 of [`docs/proposals/less-to-keep-in-step.md`](../../proposals/less-to-keep-in-step.md).

**Read in the code 2026-12-31, nothing run. The premise holds; its example is partly mended.** The shared form is `CommandRefusal` (`packages/server/src/command-refusal.ts`), used by the content commands. On the command line it becomes an exit code in `cliRefusal` (`support/refusals.ts`), and any other answer in `remoteKind` (`classify.ts`), which goes by the HTTP status.

Tables of their own: `remote-members.ts`, `remote-users.ts`, `remote-background-jobs.ts`, `remote-media-library.ts`, `remote-undo.ts`, `media-history-routes.ts`, `remote-approvals.ts`, `remote-workspaces.ts`, `translation-routes.ts` and `page-comments-routes.ts` on the server. On the command line: `jsonOf` in `work-site.ts`, `requestCall` in `workspace-requests.ts`, and the same few lines again in `workspace-commands.ts`, `approvals.ts` and `releases.ts`.

**One cause, two exit codes:**

| Cause | In a folder | With `--profile` | Documented (`docs/operations.md`) |
|---|---|---|---|
| A wrong argument the site finds: members, users, jobs, media | 2, *usage* | 8: the site answers `bad-request`, which the command line doesn't know | 2 |
| `media rollback` that needs approval, or is blocked | 8, *refused* | 6, *try again* | 8 |
| `content rollback` that needs approval | 8 | 8, by a line of its own in `undo.ts` | 8 |
| `content rollback` that is blocked | 8 | 6 | 8 |
| Media covered by a workflow | 8 | 6 | 8 |
| Not allowed: workspaces, requests, changes | 4, *sign in*, by `jsonOf`; 8 by `requestCall` | The same | 8 |
| Not allowed: members, users, media, jobs | 8 | 8 | 8 |
| A workspace that can't be published for a reason only a person can mend | 6, *try again* | 6 | 8 |

The last is the one that costs most. 6 is marked `retryable`, so a script told *try again* goes on trying what will never pass.

What comes with a refusal differs too: the advice is in `hint` or in `detail`, the list in `details` or in `items`.

## What it waits for

`1187`, which holds the codes of an import by a test and moves them, and `1091`, which touches every route. `1169` is small and has the words of *this site doesn't offer this*: build it first, or with this. Before `1177`. Step 1 is firm.

## To decide

**1. Which exit code is right where two differ.** The table above has it: what `docs/operations.md` says already.

| | Means | For | Against |
|---|---|---|---|
| **A, the documented one, everywhere** (recommended) | With `--profile`, a wrong argument ends with 2, not 8. *Not allowed* for workspaces and changes ends with 8, not 4. What only a person can mend ends with 8, not 6; 6 is left for *somebody else is changing it* | A script can trust the table. *Try again* means it | A script that waits for 4 or 6 there has to be changed. It is in the upgrade notes, with a list |
| B, only where a folder and a site differ | *Not allowed* stays 4 for workspaces, and 6 stays for a publish that is refused | Fewer scripts change | The documented table stays wrong, and 6 stays useless to a script |

**2. What a client of the remote protocol sees.** The protocol is part of the supported API.

| | Means | For | Against |
|---|---|---|---|
| **A, more is said, nothing is taken away** (recommended) | Each refusal keeps its status, `code`, `title`, `detail` and `items`, and gains `kind`, `hint` and `details`. The old names are marked as going, and go no sooner than the next major version | No client breaks. An older command line reads what it read | Two names for a while |
| B, one set of codes now | `bad-request` becomes `usage`, *not allowed* becomes `refused` | Clean at once | Breaks every client that reads a code, after v1 |

The back office's own answers (`message`, `blockers`, `refusals`) stay as they are: no script reads them.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **The table as a test,** `tests/refusals-both-ways.test.ts`: each cause, in a folder and with `--profile`, with its exit code and what comes with it. Those above that differ fail. It is a table of the refusals there are, so it is also the list for step 3.
2. **`CommandRefusal` has the kinds that are missing:** `forbidden`, `conflict`, `gone`, `invalid`, `blocked` and `unavailable`, each with its status and code in `ANSWERS`. `refusalResponse` writes the old fields and the new. A pure function with a table.
3. **The server's tables go,** a file a commit. `MemberAdminError`, `UserAdminError`, `MediaLibraryError` and `BackgroundJobError` become `CommandRefusal`. Each keeps the status and the code it has by saying them, until the old names go.
4. **A workspace's refusals say their kind.** `createWorkspaceRoutes` turns the back office's 409 into one code whatever it was for. The refusals in `workspaces.ts` say whether it is `refused`, `covered`, `blocked` or `conflict`.
5. **One mapping on the command line:** `cliErrorOf(problem)` in `classify.ts`, by `kind` first, then by code, then by status for an older site. `jsonOf`, `requestCall` and the copies of them use it.
6. **`docs/cli/` lists each code** and `docs/operations.md` takes its table from `ERROR_KINDS` and `OUTCOMES`, by `bun run generate`. The table there leaves out 22 and 23 today.

**What may break.** A site on this release and an older command line, and the other way: `remote-conformance.test.ts` and the `beside` jobs hold both. An older site sends no `kind`, so the codes are as before with one.

## Acceptance criteria

- [ ] One cause ends in one exit code, in a folder and with `--profile`: a test runs each both ways, and those that differ failed first.
- [ ] 6 is given only where trying again can help.
- [ ] The codes that changed are listed in the release notes under *Upgrading*, each with the commands it is for.
- [ ] Every refusal of the remote protocol has the status, `code`, `detail` and `items` it had, and `kind`, `hint` and `details` beside them. `remote-conformance.test.ts` passes unchanged.
- [ ] A command line of the release before reads this site's refusals as it did.
- [ ] A test fails where a file on the server or the command line keeps a table of its own.
- [ ] `bun run generate` writes the list of codes, in `docs/cli/` and `docs/operations.md`.
- [ ] No new command and no operation added, so nothing joins the pairs and sequences of `938`. No migration.
- [ ] `docs/remote-protocol.md` has the form of a refusal. Release notes, with what people would notice.

**Design.** None.

**Size:** M, right, with step 4 the largest part of it.
