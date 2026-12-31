# 1222 — Push, pull, an import and a deploy are each one change with everything in it

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** 1220, 1221

## Story

As someone who moves a site between places, I want `push`, `pull`, `site import`, `site apply` and `site deploy` to work one way, so that each puts everything into a change I can look at, publish and undo.

## Context

**Decided by the maintainer, 2026-12-31:** `push` and `pull` work against a workspace as the other commands do: push to a workspace, and publish that. No command leaves files out of its change or writes them beside it, and there is no one-step replace of a site that has content. This replaces the answer of the same day that `site apply` and `site import` leave config, packages, server code and public files out and name them.

Today `push` and `pull` replace one whole site with another at once (`copySite`, `installBundleContent`), and `site deploy` writes what no change holds beside its change (`deployRest`, `unheldOf`).

**What stays outside a change,** by rule: member types, workflows, hostnames, users and groups, members, and webhooks. A push leaves them as they are and says so once. The builder checks the list against `docs/changes.md` and `docs/workspaces.md` first: a change already holds redirects, media access and extensions' settings; blueprints are in neither list, and `1120` lets blueprint commands take a workspace where `docs/workspaces.md` says none holds them; and whether a change holds a value migration (`schema/migrations`) hasn't been checked.

**To be decided by the maintainer:**

1. **What else a push replaces today that no change holds.** The builder lists it from `copySite` first, and each item is either held by a change, left and named, or brought to the maintainer.
2. **An extension's own content** at install or update. Proposed: it goes live in one step, as now, so that an extension never runs without its content. **Decided by the maintainer, 2026-12-31:** an extension installed on the site itself (the Marketplace, `crombolo extension install`, a host's install) puts its own content live with its code, in one step, as now. Its code is live as the install ends, and it doesn't run without its content. One that comes with the site's code is in that change, code and content, and goes live at its publish.

**People who host Crombolo** answer whole-site pushes to their sites themselves, through `contentImport()`; what they need of it is in `1119`'s plan and is not changed by this story. The design is shown to them before it is built.

**From people who host Crombolo** (asked 2026-12-31; from reading their code, nothing run):

- Their remote takes a whole-site push only into a site nobody has used yet, and passes `workspaces/*` and `changes/*` through to the site. So the client chooses by what discovery offers: a site with no content takes the whole-site push as today; any other takes a change into a named workspace, over routes that exist.
- Anything new has a capability name, and the client says in words where a remote lacks it. An older client goes on working against a 0.118.0 remote, and a 0.118.0 client against a remote that is older.
- A site may refuse a change with no workspace sent from elsewhere, and the client then offers a workspace.
- A whole-site replace of a site that has content needn't be one step for them, corrected the same day: made first and published afterwards will do, as the live site is untouched until the publish. What has to hold: the publish is all or nothing; the change can say "the whole site", so that what the live site has and the package lacks goes, with templates, public files and media; what a change can't hold is named when it is made; where the live site changed between the two steps the publish says so, and the change is made again or published anyway where the person has said to, never a mixture; a host publishes it without a workflow's approval, the owner having been asked; and it works for a large site, which needs a trial. Undone as one change, it is better than restoring a backup.
- Member types and workflows: a one-step replace may bring them today. If no change holds them, a host needs another way to bring them (decision 1).

## Plan

An outline; the builder brings a plan before building.

1. **`push` and `pull`** make the difference between the two sites a change on the receiving one: in the workspace `--workspace` or `CROMBOLO_WORKSPACE` names, or a change with no workspace, as `site import` does. What the receiving site has and the other lacks is staged as deleted. `changes publish` or `workspace publish` puts it live.
2. **A site with no content** takes everything in one step: first content, as now.
3. **`site deploy`** is the import, the publish and the restart, in that order, with the rights `1120` decided. `deployRest` and `unheldOf` go.
4. **`site import` and `site apply`** name nothing as left out, apart from what stays outside a change by rule.
5. **The remote protocol:** a whole-site push becomes a change sent and staged. A 0.117.x site is pushed to as before, or refused in words: the builder says which is possible.
6. **Undo:** one `crombolo revert` of the published change takes back pages, files, packages and public files together. `site revert` of a run remains for runs made before the upgrade.

## For people who host Crombolo

**Proposed, 2026-12-31. Nothing here is built:** it is shown to people who host Crombolo first.

**In short.** A site with no content takes a whole-site push at once, as today. Any other takes the same file as a change, over the `changes/*` and `workspaces/*` routes a host passes through already, and it is live only once published. `contentImport()` keeps its options and its answer (`1119`'s plan).

| Step | Route | What is new |
| --- | --- | --- |
| Ask | `POST environments/{id}/pushes/check` | `takes` in the answer: `at-once` for a site with no content, else `change` |
| First content | `PUT environments/{id}/pushes` | Refused with 409 `push-needs-change` where the site has content, before anything is written |
| Make the change | `PUT changes/from-site?whole=true` | `whole=true`: what the site has and the file lacks is deleted in the change. `into` names a workspace; without it, it is a change with no workspace. `Crombolo-Passphrase` opens a sealed file. The answer names what the change can't hold (`leftOut`) |
| Wait for a large one | `GET changes/jobs/{id}` | `from-site` with `Prefer: respond-async` answers 202 with a job, in the shape of `jobs/{id}` |
| Publish | `POST workspaces/{key}/publish` | `accept: ["whole-site"]`, below. A change with no workspace is published here too, as now |
| Undo | `POST changes/{id}/revert` | Nothing: the whole of it is one change |

**One capability name, `whole-site-change`,** says all of the above is there.

**One answer for the whole.** A publish asks about each thing it takes away, and a whole site may take away hundreds. `accept: ["whole-site"]` agrees to all of them at once.

- It is taken only for a change made with `whole=true`, that nobody has edited, on a site where nothing was published since it was made.
- Otherwise the publish is refused with 409 `site-changed`, naming what changed, and nothing is written. The change is made again from the file and published. So the site is never a mixture of the two.
- What no answer can settle still refuses the publish, by name: a sign-in page the file removes and a rule here still uses, say.
- The publish is all or nothing, as every publish is.
- A workflow that covers it still asks for approval. An administrator publishes without it, with a reason, as for any change.

**At the back office** nothing is new. The change is listed with all it adds, changes and deletes; each removal is ticked by its kind; what was changed on both sides is settled item by item. Someone who publishes that way has chosen what stays, so the site may differ from the file.

**A site that refuses a change with no workspace** answers 409 `workspace-required`. The command says so and asks for `--workspace <name>`.

**Older and newer together:**

| Client | Remote | What happens |
| --- | --- | --- |
| 0.117 | 0.118, no content | As today |
| 0.117 | 0.118, with content | Refused in words before anything is written: upgrade `crombolo`, then push into a workspace. Its pulls, and everything else, go on as before |
| 0.118 | without `whole-site-change` | The command says that this site can only be replaced at once, and goes on only where told to with `--at-once`. The remote answers as it does today, refusals included |
| 0.118 | with it, without `takes` | It pushes; on `push-needs-change` it makes a change instead |

**Asked of people who host Crombolo:**

1. Is *made again and published* enough where the site changed in between? The other way, publishing over what changed, needs the change to hold what the site had when it was made, and to put that back.
2. Is `changes/jobs/{id}` passed through with the rest of `changes/*`, and how long may one request take before you end it?
3. Does your remote answer `pushes/check` itself? If so it needs `takes`, or relies on the last row above.

## Acceptance criteria

- [ ] `crombolo push --to <site> --workspace <name>` stages everything that differs, files included, and changes nothing live; publishing it makes the receiving site's content and files the same as the sender's.
- [ ] `crombolo pull` does the same into a workspace here; into an empty folder it starts a site, as now.
- [ ] `crombolo site deploy` publishes one change holding content, code, packages and public files, then restarts.
- [ ] `site import` and `site apply` leave out only what stays outside a change by rule, and say so once.
- [ ] One `crombolo revert` undoes all that such a change published.
- [ ] No command has a one-step replace of a site with content: a test lists the commands that write to Main and how.
- [ ] A push to a 0.117.x site, and from one, does what the plan says, with a test.
- [ ] A whole site put in place of another as one change: what the receiving site has and the other lacks goes; a failed publish leaves the site as it was; a site changed since the change was made is said, and published only where asked; tried on the large site of `945`.
- [ ] The client chooses by discovery: against a remote without the new capability it says so in words, and a site that refuses a change with no workspace is offered one.
- [ ] An extension's content: as decided.
- [ ] The pairs and sequences of `938` include a push published and undone.
- [ ] The guides and walkthroughs that push, pull or deploy are corrected, their words approved by the maintainer first, and the upgrade notes say what a script that pushes must now do.

## Implementation

- **Who may see a media item** is staged with a whole site: `withMediaAccessOf` in `settings-files.ts` lays what the file says over the site's `settings/media-access.jsonl`, by the rules an import straight to Main has (`tests/media-access-file.test.ts` has the cases). Tried both ways in `tests/import-leaves-the-rest.test.ts`.
- **Webhooks** stay outside a change (story `708`): the export has none and an import takes none.
- **Which releases left it out** was read from the code at the tags 0.74.0, 0.100.0, 0.101.0, 0.106.0 and 0.117.1, and not run there: `stageSite` came in 0.74.0 and never carried it, story `604` (0.101.0) named it as left out, and story `695` (0.106.0) sent imports through it. `push`, and an import straight to Main, kept it. The release notes have it under Security.
