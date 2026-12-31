# 1173 — Publishing is one act, however it was asked for

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1119, 1138, 1193

## Story

As a maintainer, I want one `publish` that every way of publishing goes through, so that a check added for one way holds for all of them.

## Context

Item 2 of [`docs/proposals/less-to-keep-in-step.md`](../../proposals/less-to-keep-in-step.md). One engine writes, and eight ways lead to it. Each has its own checks and its own record of who approved. Faults from the ways differing: `705`, `967`, `971`, `1000`, `1027`.

**Read in the code 2026-12-31, nothing run. The premise holds.** The engine is `runWorkspaceMerge` (`packages/content/src/workspace-merge-run.ts`), called only by `merge.run` in `packages/server/src/node-operations.ts`. What `merge.run` does holds for every way already: the trial of packages, waiting extensions, media, redirects, files held. What comes before and after it is written for each way:

| Way | Function | Checks of its own | What it leaves out |
|---|---|---|---|
| By hand, one or several | `mergeNow`, `workspaces.ts` | The right to publish, in a release, a time to unpublish that is past, a workflow, definitions left behind, refusals, clashes accepted | |
| The last approval | `approvedWhole` → `mergeApproved`, `workspace-requests.ts`, then `checkedMerge` | As `checkedMerge` | Doesn't look again at what else is scheduled |
| Without approval | `mergeWithoutApproval`, `workspace-requests.ts` | Its own, then `checkedMerge` | The same; and its record is written after the commit |
| An import nothing covers | `mergeImported`, from `import-staging.ts` | `checkedMerge` | The same |
| Approved and held | `mergeHeld`, from `mergeApproved` in `workspaces.ts` | `checkedMerge` | |
| At its time | `publishClaimed`, `workspace-go-live.ts`, by `goLive.merge` or `approvalOf().merge` | `checkedMerge` | |
| A release, by hand or at its time | `publish` and `publishClaimed`, `releases.ts`, by `options.publish` in `workspaces.ts` | Its own, by `stillReady` and `closingOf`; not `checkedMerge` | Who approved a change brought from another site |
| Site code and the API | `publishing.ts`, and `publishingFor` in `workspaces.ts` | Those of the way it asks for | |

`checkedMerge` (`workspaces.ts`) is shared by five of them, so part of the work is done.

**The two faults, both found again by reading:**

- **A release drops who approved a change from another site.** The closing step in `node-operations.ts` keeps carried approvals only where `approved` is false and there are no others. A release always passes `approved: true`. An import nothing covers loses them the same way.
- **A publish without approval is recorded after it commits.** `mergeWithoutApproval` publishes, then writes the approvals, the history and the request. A server stopped between leaves it published, with nothing that says approval was passed over.

**A third, found on the way:** only by hand, held, and a release call `recheckOthers`. After the last approval, without approval, and an import, what else is scheduled waits for its own next check, so its owner hears of a clash later.

The same refusal has several wordings: some have `In "X":` before them and some don't, and `FileMergeRefused` is turned into words in three places.

`changes apply`, which this doc named, isn't a command. The commands that publish are `workspace publish`, `release publish` and `changes publish`.

## What it waits for

- `1119` takes the direct publish in Main out, and with it part of `publishing.ts`. `1123` takes `asPublished` out.
- `1098` turns a publish round, so its files follow the commit. The engine's last part is rewritten there.
- `1193` gives `whatApprovalDoes`, `isLastApproval` and `passedOver`, which this uses.

Steps 1 and 2 are firm. Steps 3 to 6 wait: read the table again once these are in.

## To decide

**1. Publishing several workspaces together, where one is approved or has a time.** Today that is refused (`POST publish`, `workspaces.ts`): *“X” is approved: publish it on its own*. A release takes both.

| | Means | For | Against |
|---|---|---|---|
| **A, as a release does** (recommended) | An approved or scheduled workspace can be picked with others. A scheduled one loses its time, and the confirmation says so | One rule for both. Nobody makes a release only to publish two things | What had a time can go sooner, though only by somebody who may take the time off |
| B, as today | It is refused, naming the one | Nothing changes | Two rules stay, and the shared function has to know which way it was asked |

**2. Whether several published together show in *Releases*.** Inside, they become a release with no name.

| | Means | For | Against |
|---|---|---|---|
| **A, no** (recommended) | *Changes* shows them as today. *Releases* and `crombolo release list` leave them out | People notice nothing. Whoever may not manage releases can still do it | The database holds releases no screen shows |
| B, yes | It is listed as published, called by its workspaces' names | What went together can be seen together | Somebody with no right to *Releases* makes one. A list of releases nobody planned |

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Failing tests first,** one for each of the three faults: carried approvals in `releases.test.ts`; a stop after the commit of a publish without approval, by the random stops' `reached` points; a clash told after the last approval in `workspace-go-live.test.ts`. Then `tests/publish-every-way.test.ts`: each way against each check, with the refusal's code and words as they are now.
2. **Mend the three where they are.** The approvals and the request's end move into the transaction by the `closing` that `mergeHeld` uses. This can land alone.
3. **`mayPublish(read, how)`** in a new `packages/content/src/publish-decisions.ts`: pure, given what was read, returns the refusals in one order. `how` is by hand, approved, without approval, imported, held, at its time or a release. Tried by a table.
4. **`publish(what, how, by)`** in `packages/server/src/publish.ts`: reads, asks `mayPublish`, calls `merge.run` with the approvals, the request's end and the time's end written in its transaction, then tells people and looks at the others. `checkedMerge` becomes it.
5. **The ways move over, one commit each:** held, the last approval, imported, at its time, without approval, by hand, a release.
6. **Several together** goes last: a release marked as having no name, made and published in one transaction. It asks for the right to publish each workspace, never for *Releases*. An approved or a scheduled one is taken, and the time comes off. `releases-list.ts` leaves it out.
7. **The words of a refusal are in one place,** beside `mayPublish`. `tests/writers-to-main.test.ts` fails where anything but `publish` calls `merge.run`.

**What may break.** The order of refusals: a script sees the first. Step 1's table holds it. The locks: `mergeWithoutApproval` claims the parts before it publishes and gives them back where it is refused. That claim stays, or two people do it at once (`held-locks.test.ts`). `mergeNow` alone catches `RequestRefused`.

**Shares** the mark of a release with no name with `1174`: whichever is built first adds it.

**Not in it:** the engine itself, which is `1191`'s and `1098`'s.

## Acceptance criteria

- [ ] The three faults each have a test that failed first, on SQLite and Postgres.
- [ ] Every way of publishing goes through one function, and a test fails where another calls the engine.
- [ ] Who approved, that approval was passed over and the end of the request are written in the publish's transaction: a server stopped at any point leaves all or none, tried by the random stops.
- [ ] A change brought from another site keeps who approved it when it is published in a release, or with others.
- [ ] After every way, what else is scheduled is looked at again.
- [ ] Several published together, one of them approved or scheduled, behave as decided above, and none shows in *Releases*.
- [ ] Each refusal has one wording and one code whichever way asked. Those that changed are in the release notes.
- [ ] What pins the rest passes unchanged: `workspace-merge*`, `published-together*`, `releases*`, `release-asks-about-each-other`, `workspace-go-live*`, `workspace-until`, `covered-import-published`, `publishing*` and `held-locks`.
- [ ] No function of 150 lines arrives or grows; the lengths before and after are here.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases. No operation is added, so nothing joins them.
- [ ] No new `crombolo` command: `workspace publish`, `release publish` and `changes publish` do it already. If it adds a migration, that is undone in every test that rewinds.
- [ ] `docs/workspaces.md` has the table of ways. Release notes, with what people would notice.

**Design.** None needed: a confirmation gains one line.

**Size:** L, right. Steps 1 and 2 are S and could be a story of their own.
