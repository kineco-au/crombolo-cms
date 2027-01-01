# 1222 — Push, pull, an import and a deploy are each one change with everything in it

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** 1220, 1221, 1255, 1256, 1257, 1258, 1259

## Story

As someone who moves a site between places, I want `push`, `pull`, `site import`, `site apply` and `site deploy` to work one way, so that each puts everything into a change I can look at, publish and undo.

## Context

**Decided by the maintainer, 2026-12-31:** `push` and `pull` work against a workspace as the other commands do: push to a workspace, and publish that. No command leaves files out of its change or writes them beside it, and there is no one-step replace of a site that has content. This replaces the answer of the same day that `site apply` and `site import` leave config, packages, server code and public files out and name them.

Today `push` and `pull` replace one whole site with another at once (`copySite`, `installBundleContent`), and `site deploy` writes what no change holds beside its change (`deployRest`, `unheldOf`).

**What stays outside a change,** by rule: member types, workflows, hostnames, users and groups, members, and webhooks. A push leaves them as they are and says so once. The builder checks the list against `docs/changes.md` and `docs/workspaces.md` first: a change already holds redirects, media access and extensions' settings; blueprints are in neither list, and `1120` lets blueprint commands take a workspace where `docs/workspaces.md` says none holds them; and whether a change holds a value migration (`schema/migrations`) hasn't been checked.

**To be decided by the maintainer:**

1. **What else a push replaces today that no change holds.** The builder lists it from `copySite` first, and each item is either held by a change, left and named, or brought to the maintainer.
2. **An extension's own content** at install or update. Proposed: it goes live in one step, as now, so that an extension never runs without its content. **Decided by the maintainer, 2026-12-31:** an extension installed on the site itself (the Marketplace, `crombolo extension install`, a host's install) puts its own content live with its code, in one step, as now. Its code is live as the install ends, and it doesn't run without its content. One that comes with the site's code is in that change, code and content, and goes live at its publish.

**Workflows and member types. Decided by the maintainer, 2026-12-31, and revised the same day:** a push, a pull, a replace and a deploy leave them as they are and say which of them differ, with the commands that set them. No change holds them: `540` and `674` stand. No command brings them from another site: one that did was proposed (`crombolo site bring`) and refused, "no to that - have specific member group and workflow commands". "Member group" is read here as member type, which is what was asked about; that reading is being checked with the maintainer. They are set by their own commands, on a hosted site too (`1256`).

**User groups. Decided by the maintainer, 2026-12-31:** a push, a pull, a replace and a deploy never bring them, whoever asks. They are left as they are and named where they differ, with the commands that set them: "they can be set via CLI commands". What an ordinary change does with `schema/user-groups/*.ts` stays as it is.

**The same for every import of a site package. Decided by the maintainer, 2026-12-31:** `site import`, `site apply`, `site import --replace` and `site deploy` all leave user groups and name the ones that differ, with the commands that set them. Today an administrator's import and deploy put them in the change. A change made in a workspace that holds a group's file stays as it is, for an administrator alone.

For the release notes, under *Upgrading*: "A site package no longer brings user groups. `site import`, `site apply`, `site import --replace`, `site deploy`, `push` and `pull` leave the site's own as they are, and name those that differ. Set them with `crombolo users groups`, with `--profile` for a hosted site."

- **In a site's own folder** the commands set all of a group: `crombolo users groups new`, `update` (name, description, icon, sections, permissions, languages, start places, shared fields, owners), `access`, `export` and `remove`.
- **On a hosted site they don't yet:** `1255`, which this decision rests on.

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

**Jobs** are `1257`, a story of its own (the maintainer, 2026-12-31): the command and the back office both ask for one, for a whole-site change as for any other.

**A host's own refusal** is shown in the host's words, a 413 for a file larger than it takes among them.

**At the back office** nothing is new but the wait. The change is listed with all it adds, changes and deletes; each removal is ticked; what was changed on both sides is settled item by item. Someone who publishes that way has chosen what stays, so the site may differ from the file.

**Carried on to another site** by `changes/{id}/bundle`, such a change deletes what it names. The bundle holds no word of a whole site, so nothing else is taken there for being absent from the file. One thing to know, as for any change today: a page it deletes goes with all that is below it there, pages it never named included. The publish there asks, with how many (*12 pages go with it*). A test is written for both.

**`contentImport()`** goes on replacing a site that has content, in one act, with no approval asked, as `1119`'s plan lists. `replace`, `firstContent`, `publish`, `resolveAll`, `skipWorkflows`, `installTemplates` and `allowMissingBlobs` stay, and so does the answer. Two things differ underneath:

- It is made as a change and published within the call, so an undo of it is an undo of a change.
- Templates come where `runtimeInstalls` is off too. Today a replace written straight to Main refuses them there (`tests/bundle-install.test.ts`), so a host turns the setting on for that one call, with `installTemplates: true`. That goes on working.

**The call they make, which stays one act with nothing new to pass:** `contentImport({ ...config, runtimeInstalls: true }, …, { vouchedBy: 'host' })` with `replace: 'replace'`, `replaceFiles`, `resolveAll: 'take-bundle'`, `publish: true`, `installTemplates: true`, `backupTaken`, sometimes `allowMissingBlobs`, and no `stage`, `skipWorkflows` or `firstContent`. The live sites they replace so run with `CROMBOLO_WORKFLOWS=false` and `mainWorkspaceOnly` off; the site people edit on has workflows as any site does. So a replace with no `stage` makes and publishes its change itself. `1119` names the tests.

**Workflows and member types** stay as the site has them in all of the above, `contentImport()` with a replace included, which brings them today. From 0.118.0 a `replace: 'replace'` leaves a member type or a workflow alone that the file lacks, and takes no field from one the file holds differently. The answer names each that differs, by kind and name.

**A host sets them in its own process** with a function of `1256`, before a replace or after it. What people who host asked of it is kept there.

**A site nobody has used. Decided by the maintainer, 2026-12-31:** packages never carry anything that belongs to the site as a whole, with no exception for an empty site. A named set-up step brings those things once, for an administrator or a host, in this order: environments and languages, how addresses are built, user groups, member types, member groups, workflows. It is refused once the site has been used. It is defined in a file of its own, which a package may carry and nothing but the step reads. That is `1258`.

**A site that refuses a change with no workspace** answers 409 `workspace-required`. The command says so and asks for `--workspace <name>`.

**Older and newer together:**

| Client | Remote | What happens |
| --- | --- | --- |
| 0.117 | 0.118, unused | As today |
| 0.117 | 0.118, used | Refused in words before anything is written: upgrade `crombolo`, then push into a workspace. Its pulls, and everything else, go on as before |
| 0.118 | without `whole-site-change` | The command says that this site can only be replaced at once, and goes on only where told to with `--at-once`. The remote answers as it does today, refusals included |
| 0.118 | with it, without `push-check` or `takes` | It pushes; on `push-needs-change` it makes a change instead |

The second and third rows are to be decided by the maintainer. People who host find the second fine. They also find these fine: jobs with a heartbeat, wanted in the same release as whole-site changes; the one `whole-site` entry; making a change again as a later story; and a deleted page taking what is below it, asked with the count.

## A replace leaves what belongs to the whole site (built 2026-12-31)

A replace written to Main of a site that has a member or a page leaves its member types, workflows and user groups, and the file's don't come in. `contentImport()` and its check name those that differ, as `left`. What is decided is in `sites-own.ts`, pure; `replacingWith` in `site-replace.ts` reads. A site's first content still brings them where it has no member, until `1258` is built.

**Two things `1119` pinned as they were,** in `tests/host-import.test.ts`:

- **The file's workflows came in beside the site's.** They no longer do, in a site in use.
- **A workflow here that names a type the file lacks refused the replace,** with nothing changed. It still does. The same now holds for a member type here that uses a data type the file lacks, which was replaced before and so never stopped it.

**Decided by the maintainer on 2026-12-31 (question 58): A. What becomes of a replace where something that stays uses something that goes.**

- **A, chosen. Refused, naming the missing file, with nothing changed.** *For:* nothing here stops working unseen, and it is how a replace treated a workflow before. *Against:* somebody has to change the workflow or the member type first. For a host's live site, where workflows are off, that is by `1256`'s function for a member type; there is none for a workflow.
- **B, not chosen. The replace goes through.** The workflow stays and names nothing, and the back office marks it. *For:* one act. *Against:* a definition that doesn't load stops the next sync today, so a workflow and a member type would each need a state of their own for this. A workflow that names nothing covers nothing, so pages go live with no approval.
- **C, not chosen. What is used stays as well,** the page type or data type kept because something here uses it. *For:* one act, and nothing breaks. *Against:* the site isn't the same as the file, and a type nobody asked for stays.

**Said in a sentence of its own,** in the refusal and in the summary `crombolo site import` shows first, in words the maintainer approved on 2027-01-01, each thing named with its kind as the back office says it. One: `The member type "Customer" here uses the data type "Shelf" (components/data-types/shelf.type.ts), which the file doesn't have. Change it first, or add that to the file. Nothing was changed.` Several are a line each, then `Change these first, or add what they use to the file. Nothing was changed.` The summary leaves out the last sentence. Where the file has the definition but under another name inside, the general sentence for a schema with problems is still what is said.

**For `1119`'s row "a whole-site replace":** it can go when a replace is made as a change and published within its call. Until then `installBundleContent` in `bundle-install.ts` calls `pruneSite`, and nothing else does. So a test may look for `pruneSite(` there: while it is found the row has to be in the table, and once it isn't the row has to be gone.

**Its undo is done at once by an administrator until then** (`WHOLE_SITE` in `cannotHold`, `change-undo.ts`), for two things that were lost in an undo made as a change: who may see a media item, and the folders of blueprints. The first no longer needs it. Without the line, `undo-gives-back.test.ts` passes for who may see an item and fails for the folders, which `1302` puts back. The line is one for the whole replace, so it stays until `1302` is in, and then goes with this row or before it.

**Still so until a replace is a change:** a file in `components/`, `css/` or `scripts/` that a site file doesn't carry is taken away by a replace. A line for the release notes goes in with that.

**`tests/extension-with-site-code.test.ts` passes** with `1220`'s install and `1259`: an extension that comes with the site's code is in its change and live at its publish.

## Acceptance criteria

- [ ] `crombolo push --to <site> --workspace <name>` stages everything that differs, files included, and changes nothing live; publishing it makes the receiving site's content and files the same as the sender's.
- [ ] `crombolo pull` does the same into a workspace here; into an empty folder it starts a site, as now.
- [ ] A pull into a site whose content is locked does as the maintainer decides. Today `crombolo pull --from b --yes` in such a site's own folder replaces the whole site: tried for `1277`, its only page went to the recycle bin and b's was live. Sent over the remote the same is refused, as the protocol classes a push into a site (`pushes`) as a change to its content (409 `content-locked`). **The question for the maintainer:** (a) refuse it once the site has content, and allow it into an empty one; (b) refuse it always, and fill such a site with `site apply`; or (c) leave it.
- [ ] `crombolo site deploy` publishes one change holding content, code, packages and public files, then restarts.
- [ ] `site import` and `site apply` leave out only what stays outside a change by rule, and say so once.
- [ ] One `crombolo revert` undoes all that such a change published.
- [ ] No command has a one-step replace of a site with content: a test lists the commands that write to Main and how.
- [ ] A push to a 0.117.x site, and from one, does what the plan says, with a test.
- [ ] A whole site put in place of another as one change: what the receiving site has and the other lacks goes; a failed publish leaves the site as it was; a site changed since the change was made is said, and published only where asked; tried on the large site of `945`.
- [ ] `accept: ["whole-site@<mark>"]` publishes exactly what `toAccept` and `losing` showed, and nothing where the change, its losses or Main are another by then; each thing that counts as a change of Main, and each that doesn't, is tried.
- [ ] Making, publishing and undoing a whole-site change are waited for as jobs (`1257`), from the command and the back office.
- [ ] The change is made again from the file the site has, and needs approval again.
- [ ] A push, a pull, a replace and a deploy leave workflows and member types, and name those that differ and the commands that set them.
- [x] A replace leaves a member type and a workflow the file lacks, and every field of a member type the file holds differently, with the values members have in it. `contentImport` names each that differs. A test for each.
- [x] A replace where a member type or a workflow kept here uses something the file lacks is refused, naming the missing file, with nothing changed. A test for each.
- [ ] `push`, `pull`, `site import`, `site apply`, `site import --replace` and `site deploy` each leave user groups, whoever runs them, and name those that differ and the commands that set them: a test for each command. A change made in a workspace that holds a group's file is still taken from an administrator alone, with a test. The line under *Upgrading* is in the release notes.
- [ ] Carried to another site, it takes away only what it names and what is below that.
- [ ] The client chooses by discovery and by the refusal: against a remote without the new capability it says so in words, and a site that refuses a change with no workspace is offered one.
- [ ] An extension's content: as decided.
- [ ] The pairs and sequences of `938` include a push published and undone.
- [ ] The guides and walkthroughs that push, pull or deploy are corrected, their words approved by the maintainer first, and the upgrade notes say what a script that pushes must now do.

## Implementation

- **Who may see a media item** is staged with a whole site: `withMediaAccessOf` in `settings-files.ts` lays what the file says over the site's `settings/media-access.jsonl`, by the rules an import straight to Main has (`tests/media-access-file.test.ts` has the cases). Tried both ways in `tests/import-leaves-the-rest.test.ts`.
- **Webhooks** stay outside a change (story `708`): the export has none and an import takes none.
- **Which releases left it out** was read from the code at the tags 0.74.0, 0.100.0, 0.101.0, 0.106.0 and 0.117.1, and not run there: `stageSite` came in 0.74.0 and never carried it, story `604` (0.101.0) named it as left out, and story `695` (0.106.0) sent imports through it. `push`, and an import straight to Main, kept it. The release notes have it under Security.
