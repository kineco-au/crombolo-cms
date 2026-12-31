# 1181 — Replacing a site is one operation

**Epic:** K — Moving content · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1095, 1119

## Story

As a developer, I want `site import --replace`, `push` and `pull` over a folder to check the same things, so that a dry run of any of them tells the whole truth.

## Context

Item 10 of [`docs/proposals/less-to-keep-in-step.md`](../../proposals/less-to-keep-in-step.md). Faults: `836`, `860`, `978`, `985`. Read in the code of the 0.118.0 branch 2026-12-31, nothing run.

**What `1222` leaves of it.** After `1222` no command replaces a site that has content in one step. `site import --replace`, `push` and `pull` each make one change, with what the other site lacks staged as deleted, and it is published afterwards. So the one operation the title asks for is `1222`'s. What is left is **the check before it: what each says before anything is sent or staged.**

**What each says today:**

| | Its check | What it doesn't say |
|---|---|---|
| `site import --replace` (`commands/site/import.ts`) | `siteReplaceCheck` in `operations/commands.ts`: the import's check, and `replaceSummary` | What only the staging finds |
| `push` and `pull` between folders (`copySite` in `support/site-copy.ts`) | The same, but it prints only what goes, comes back, is taken down or keeps its rule, and how many files | Changes of types, types that go, workflows that cover it, problems found |
| `push` to a hosted site (`sendPush` in `remote/transfer.ts`, `pushCheck` in `remote.ts`) | A check of its own. It sends only names: item keys, file paths, what is live | Counts of new and changed items, what comes back, types, workflows, conflicts, media, and what the site would refuse: code, a missing requirement, a signature, locked definitions |
| `changes stage` (`changes/from-site?check=true`) | The staging itself, taken back | Nothing, but it sends the whole file |

A pull into an empty folder has nothing to check: `--dry-run` says it would start a site.

## What it waits for

- **`1222`:** the three as they will be. If its builder makes one check for the three, this story is closed with it.
- **`1187`:** `pushRefusal`, and what a hosted site says of workflows before a push.
- **`1095`:** the check's plan says all that will happen.
- **`1106`:** what a dry run must be.
- **`1119`,** through `1222`.

Step 1 is firm. The others are firm in what they do; the functions are named again once `1222` is in.

## To decide

**What a push's dry run sends to a hosted site.** The site can only answer about what it is told.

| | What a person sees | For | Against |
|---|---|---|---|
| **A: everything but the bytes of media and public files, which are named by their hash** (recommended) | The full answer, in seconds for most sites | The site runs its own check, the one the push runs. `1221` fetches bytes by hash already | A dry run sends the site's text and code, so it needs the rights a push needs. A new capability |
| B: only names, as now | A quick answer, with a line saying what it can't tell | Nothing to build at the other end | A push can still be refused after a dry run said yes |
| C: the whole file | The full answer | The simplest | A site with gigabytes of media sends them all to be told no |

With A, a site of an older release is asked the old way, and the command says what that site can't tell.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Read the three again after `1222`,** correct the table above, and write `tests/replace-checks-agree.test.ts`, failing first: the same two sites, with a type changed, an item only the receiver has, one in its bin, a workflow that covers a page, a file changed on both and a package missing, asked by all three. Each has to give the same findings.
2. **One pure function puts the answer together,** `replaceFindings`, in a file of its own with a table of cases. It is given the import's plan, `replaceSummary`, what workflows cover, the differences of types and what is refused. `siteReplaceCheck` reads and calls it.
3. **One printer** in the command line for all three, from what `site import --replace` prints. `copySite` loses its shorter one.
4. **The hosted check,** as decided. For A: the remote takes a bundle whose media and public files are named by hash (`manifest.media` can say `referenced` today), runs the same check, and writes nothing. A capability in discovery. `pushes/check` goes on answering older command lines.
5. **A dry run is that check and nothing else,** as `1106` has it, and the real run refuses for the same reasons in the same words.

**What may break.** Fields of `-o json`: they are added to, and none goes. A script that relied on a push's dry run passing where the push is refused now gets the refusal, with the exit code the push gives; the release notes say so.

**Design.** None: it is the command line's.

**Size:** M with A, S with B.

## Acceptance criteria

- [ ] `tests/replace-checks-agree.test.ts` fails first. `site import --replace`, `push` between folders and to a hosted site, and `pull` then give the same findings for the same two sites, on SQLite and Postgres.
- [ ] A dry run names everything the real run would refuse or change, workflows among them, in the same words. Where a site can't tell, the command says what it can't.
- [ ] A dry run writes nothing at either end, and sends what was decided and no more.
- [ ] A site on the release before is still pushed to and pulled from, and its command line is still answered, shown by the `beside` jobs or a test of the remote.
- [ ] The three keep their flags, exit codes and the fields of `-o json`; what is added is listed in the release notes.
- [ ] What is found is put together by one function with a table of cases. No function of 150 lines or more arrives or grows.
- [ ] No new command: the three have `--dry-run` already. No operation is added, so nothing joins the pairs of `938`. The sequences with the second site make the check before a replace and compare it with what follows.
- [ ] The route and its capability are in the remote protocol's docs. `docs/content-transfer.md`, “Replacing a site”, says what the check covers, and the release notes say what people would notice.
