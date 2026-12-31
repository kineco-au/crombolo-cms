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

**Workflows and member types. Decided by the maintainer, 2026-12-31:** a push, a replace and a deploy leave them as they are, say which of them differ, and name the command that brings them. One command brings only those two, at once, for an administrator, and is recorded in the audit log. No change holds them: `540` and `674` stand. It has a dry run that says what would change, a remote route with a capability name, and words for a site that is older.

**User groups. Decided by the maintainer, 2026-12-31:** a push, a pull, a replace and a deploy never bring them, whoever asks. They are left as they are and named where they differ, with the commands that set them: "they can be set via CLI commands". A deploy brings them today, so the release notes say under *Upgrading* that it no longer does. What an ordinary change does with `schema/user-groups/*.ts` stays as it is.

- **In a site's own folder** the commands set all of a group: `crombolo users groups new`, `update` (name, description, icon, sections, permissions, languages, start places, shared fields, owners), `access`, `export` and `remove`.
- **On a hosted site they don't yet.** With `--profile`, `update` changes only start places, shared fields and owners, and `access` a page's permissions; there is no making, listing, showing, renaming or removing, and no sections, permissions or languages. This decision rests on that being closed, in a story of its own.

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

**Proposed, 2026-12-31. Nothing here is built.** People who host Crombolo were shown it the same day and answered that it fits how they work; what they asked for is in it. The maintainer's decisions are still to come.

**In short.** A site nobody has used takes a whole-site push at once, as today. Any other takes the same file as a change, over the `changes/*` and `workspaces/*` routes a host passes through already, and it is live only once published. `contentImport()` keeps its options and its answer (`1119`'s plan).

| Step | Route | What is new |
| --- | --- | --- |
| Ask, where `push-check` is listed | `POST environments/{id}/pushes/check` | `takes` in the answer: `at-once` or `change` |
| First content | `PUT environments/{id}/pushes` | Refused with 409 `push-needs-change` where the site is used, before anything is written |
| Make the change | `PUT changes/from-site?whole=true` | What the site has and the file lacks is deleted in the change. `into` names a workspace; without it, it is a change with no workspace. `Crombolo-Passphrase` opens a sealed file. The answer names what the change can't hold (`leftOut`) |
| Make it again | `POST changes/{id}/again` | From the file the site was sent, without sending it a second time |
| Publish | `POST workspaces/{key}/publish` | `accept: ["whole-site@<mark>"]`, below |
| Undo | `POST changes/{id}/revert` | The whole of it is one change |
| Wait | `GET changes/jobs/{id}` | `Prefer: respond-async` on each of the four writes above from *Make the change* on answers 202 with a job, in the shape of `jobs/{id}` |

**One capability name, `whole-site-change`,** says all of the above is there. `whole=true` stays in the query, so that a host can refuse it without reading the body.

**`{key}` of a change with no workspace** is in the answer that made it (`workspace.key`) and in `GET workspaces`, where it is marked `changeOnly`: it is stored as a workspace is. Making one never publishes it. Today `from-site` refuses a request without `into`, so this is new.

**The client follows the refusal.** It never decides that a site is unused: only `takes`, or `push-needs-change`, says so, and a host may count a site as used sooner than the site does. On the refusal it goes on to `from-site` with the file it has built already.

**One answer for the whole.** A publish asks about each thing it takes away, and a whole site may take away hundreds.

- **Shown first.** `GET workspaces/{key}/publish` gives `toAccept`, each thing with its counts; for a change made with `whole=true` it also gives one entry for all of it, `whole-site`, with the counts by kind and its `accept`. `GET …/losing?item=whole-site` lists every item, in pages. What the reader may not open is counted and not named.
- **What was shown is what goes.** The `<mark>` in `accept` is of that list and of Main as it was then. Where either is another by the publish, nothing is written.
- **Taken only** for a change made with `whole=true` that nobody has edited, on a site where Main hasn't changed since it was made. Otherwise 409 `site-changed`, naming what changed, and saying that the change has to be made again, and approved again where a workflow covers it.
- **Main has changed** where anything was published or saved into it, a scheduled time that came due among them. A draft in another workspace, a form entry, a member who signs up and a sign-in are no change.
- What no answer can settle still refuses the publish, by name: a sign-in page the file removes and a rule here still uses, say.
- The publish is all or nothing, as every publish is. A workflow that covers it asks for approval; an administrator publishes without it, with a reason, as for any change.

**Made again from the file the site has.** The file is kept, sealed as it came, until the change is published or discarded. Its passphrase is sent again, and never kept. It counts towards nothing the site shows, and goes with the change.

**Jobs.** Today only a pull and a push are jobs. A publish and an undo are answered on their own connection, for up to an hour (`1237`); a proxy may close it before that, and the site carries on. `crombolo` then says that a publish or a staging *may still be* going on and how to look, and says nothing of the kind for an undo.

- A job is a row in the database, so every server of the site answers for it.
- One whose server went away ends as failed. For a push that takes up to 10 minutes today, and a step longer than that is called failed while it still runs, as nothing says in between that it is alive. These jobs say so each few seconds, and are failed after a minute of silence.
- **A stopped publish has happened or not** (`1098`), so its job ends as what the change is, published or not, and never as failed where the change is live.
- The back office and the command both use it for a whole-site change.

**A host's own refusal** is shown in the host's words, a 413 for a file larger than it takes among them.

**At the back office** nothing is new but the wait. The change is listed with all it adds, changes and deletes; each removal is ticked; what was changed on both sides is settled item by item. Someone who publishes that way has chosen what stays, so the site may differ from the file.

**Carried on to another site** by `changes/{id}/bundle`, such a change deletes what it names. The bundle holds no word of a whole site, so nothing else is taken there for being absent from the file. One thing to know, as for any change today: a page it deletes goes with all that is below it there, pages it never named included. The publish there asks, with how many (*12 pages go with it*). A test is written for both.

**`contentImport()`** goes on replacing a site that has content, in one act, with no approval asked, as `1119`'s plan lists. `replace`, `firstContent`, `publish`, `resolveAll`, `skipWorkflows`, `installTemplates` and `allowMissingBlobs` stay, and so does the answer. Two things differ underneath:

- It is made as a change and published within the call, so an undo of it is an undo of a change.
- Templates come where `runtimeInstalls` is off too. Today a replace written straight to Main refuses them there (`tests/bundle-install.test.ts`), so a host turns the setting on for that one call, with `installTemplates: true`. That goes on working.

**The call they make, which stays one act with nothing new to pass:** `contentImport({ ...config, runtimeInstalls: true }, …, { vouchedBy: 'host' })` with `replace: 'replace'`, `replaceFiles`, `resolveAll: 'take-bundle'`, `publish: true`, `installTemplates: true`, `backupTaken`, sometimes `allowMissingBlobs`, and no `stage`, `skipWorkflows` or `firstContent`. That site runs with `CROMBOLO_WORKFLOWS=false` and `mainWorkspaceOnly` off. So a replace with no `stage` makes and publishes its change itself. `1119` names the tests.

**Workflows and member types** stay as the site has them in all of the above, `contentImport()` with a replace included, which brings them today. From 0.118.0 a `replace: 'replace'` leaves a member type or a workflow alone that the file lacks, and takes no field from one the file holds differently. The answer names each that differs, by kind and name.

**A host brings them by a call of their own,** `bringWorkflowsAndMemberTypes(config, { bundle, … }, vouch)` from `@crombolo/crombolo/host`. Its name, and those of the command and the route that do the same, are with the maintainer. Asked for by people who host Crombolo, 2026-12-31:

1. **Either kind alone:** `only: 'member-types'` or `only: 'workflows'`, and `--only` on the command. A workflow that names a user group the site lacks doesn't then refuse the member types.
2. **Before a replace or after it,** from the same file. Before is the order they use: check, ask about any loss, bring the member types, then replace the content, so no template runs without a field it needs.
3. **`check: true` counts what is lost:** the member type, the field, and how many members have filled it in. `accept` is tied to what was shown, so where more would be lost by then it is refused, as a publish is.
4. **No restart, and none broken:** below.
5. **Trusted as `contentImport()` is:** `vouchedBy: 'host'`, with `runtimeInstalls` off too, and the passphrase of a sealed file taken.
6. **It says it is there:** the export itself in process, and the capability on the remote, so that a site which has it is told from one that hasn't during an upgrade.

**How they reach every server today,** read in the code and not run:

- **A workflow** is read from the database each time it is asked about (`readWorkflows`), so every server judges by it at once. Saving one records the definitions' hash and raises no version, and a start in production takes it, with the files from before the save too (`1224`).
- **A member type** is synced with a new version, and a cache instruction tells the other servers, which take it up as they run, within 5 seconds (`1066`). That holds for a version raised by a running server or an import, which says so beside it (`Crombolo.SchemaRaised`). `crombolo types sync` says nothing, and the others then wait for a deploy. So this call has to say so, as an import does, from a task beside the servers too.
- **The files** are written in the folder of whoever makes the call. A server with a folder of its own goes on with the files it has, and starts again on them, as the version was raised by a site as it ran. A deploy whose files lack the change and have a newer version puts them back as they were: the files a host builds from have to take it in.
- A test for each: two servers, one of them started again in production afterwards, on its own older files.

**To be decided by the maintainer: a site with neither content nor members.** People who host would like both kinds to come in the same act as first content there, decided by what the site holds and never by the option passed: their `firstContent` may go into a site that has content, where left out and named is right.

- *What it takes:* one question asked under the import's lock, whether the site has any page, media item, Library item or member, the bin included; and both kinds written in the import's transaction. It is small. The same rule would serve a whole-site push into such a site, and `crombolo pull` into an empty folder, which starts a site.
- *What it risks:* a workflow arrives with nobody having looked at it, and covers what is made from then on. One that names a user group the site lacks would refuse first content, or has to be left out and named, which is proposed. No member and no content can be lost, as there is none. An open workspace or a waiting request doesn't count as content, so a site with one should count as used.

**A site that refuses a change with no workspace** answers 409 `workspace-required`. The command says so and asks for `--workspace <name>`.

**Older and newer together:**

| Client | Remote | What happens |
| --- | --- | --- |
| 0.117 | 0.118, unused | As today |
| 0.117 | 0.118, used | Refused in words before anything is written: upgrade `crombolo`, then push into a workspace. Its pulls, and everything else, go on as before |
| 0.118 | without `whole-site-change` | The command says that this site can only be replaced at once, and goes on only where told to with `--at-once`. The remote answers as it does today, refusals included |
| 0.118 | with it, without `push-check` or `takes` | It pushes; on `push-needs-change` it makes a change instead |

The second and third rows are to be decided by the maintainer. People who host find the second fine. They also find these fine: jobs with a heartbeat, wanted in the same release as whole-site changes; the one `whole-site` entry; making a change again as a later story; and a deleted page taking what is below it, asked with the count.

## Acceptance criteria

- [ ] `crombolo push --to <site> --workspace <name>` stages everything that differs, files included, and changes nothing live; publishing it makes the receiving site's content and files the same as the sender's.
- [ ] `crombolo pull` does the same into a workspace here; into an empty folder it starts a site, as now.
- [ ] `crombolo site deploy` publishes one change holding content, code, packages and public files, then restarts.
- [ ] `site import` and `site apply` leave out only what stays outside a change by rule, and say so once.
- [ ] One `crombolo revert` undoes all that such a change published.
- [ ] No command has a one-step replace of a site with content: a test lists the commands that write to Main and how.
- [ ] A push to a 0.117.x site, and from one, does what the plan says, with a test.
- [ ] A whole site put in place of another as one change: what the receiving site has and the other lacks goes; a failed publish leaves the site as it was; a site changed since the change was made is said, and published only where asked; tried on the large site of `945`.
- [ ] `accept: ["whole-site@<mark>"]` publishes exactly what `toAccept` and `losing` showed, and nothing where the change, its losses or Main are another by then; each thing that counts as a change of Main, and each that doesn't, is tried.
- [ ] Making, publishing and undoing such a change are jobs where asked, read from another server, and never failed where the change is live; a job whose server went away ends within a minute.
- [ ] The change is made again from the file the site has, and needs approval again.
- [ ] A push, a replace and a deploy leave workflows and member types, name those that differ and the command that brings them. The command brings only those two, for an administrator alone, is in the audit log, and says beforehand with a dry run what would change; a remote without its capability is said in words.
- [ ] A replace leaves a member type and a workflow the file lacks, and every field of a member type the file holds differently, with the values members have in it. `contentImport` names each that differs. A test for each.
- [ ] Bringing them: either kind alone; before a replace and after; the loss counted by type, field and members, and refused where it has grown since it was shown; with `runtimeInstalls` off and a sealed file; taken by a second server with no restart, and by a production start afterwards.
- [ ] A push, a pull, a replace and a deploy leave user groups, and name those that differ and the commands that set them. The release notes say it under *Upgrading*.
- [ ] Carried to another site, it takes away only what it names and what is below that.
- [ ] The client chooses by discovery and by the refusal: against a remote without the new capability it says so in words, and a site that refuses a change with no workspace is offered one.
- [ ] An extension's content: as decided.
- [ ] The pairs and sequences of `938` include a push published and undone.
- [ ] The guides and walkthroughs that push, pull or deploy are corrected, their words approved by the maintainer first, and the upgrade notes say what a script that pushes must now do.

## Implementation

- **Who may see a media item** is staged with a whole site: `withMediaAccessOf` in `settings-files.ts` lays what the file says over the site's `settings/media-access.jsonl`, by the rules an import straight to Main has (`tests/media-access-file.test.ts` has the cases). Tried both ways in `tests/import-leaves-the-rest.test.ts`.
- **Webhooks** stay outside a change (story `708`): the export has none and an import takes none.
- **Which releases left it out** was read from the code at the tags 0.74.0, 0.100.0, 0.101.0, 0.106.0 and 0.117.1, and not run there: `stageSite` came in 0.74.0 and never carried it, story `604` (0.101.0) named it as left out, and story `695` (0.106.0) sent imports through it. `push`, and an import straight to Main, kept it. The release notes have it under Security.
