# 1309 — Four answers say what a person can use

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 1119

## Story

As someone who is refused something, I want the answer to say what I can do, in words I know and once, so that I don't have to ask or guess.

## Context

Found while `1119` was built, none of them mended there. The words the maintainer approved are under *Built*.

| Where | Today | Instead |
|---|---|---|
| A change made in one step is edited (`CHANGE_READ_ONLY`, `packages/server/src/workspaces.ts`) | This change was made in one step, so it can’t be edited as it is. Make it a workspace to go on with it. | This change was made in one step, so it can’t be edited as it is. Use *Edit in workspace* to go on with it. |
| A package with templates or the site's code is brought into a change without the permission (`change-transfer.ts`) | It carries templates or the site's own code, which needs "Install code on this site" (Crombolo.Remote.InstallCode). | It has templates or code of the site's own in it. To bring it in you need the permission "Install code on this site", which an administrator gives to a group. |
| An extension's settings are saved in Main (`keepSettings`, `packages/server/src/bundle-admin.ts`, which puts a refusal's title and detail together) | Main takes changes only from a workspace. Main takes changes only from a workspace: make this change in one. | Main takes changes only from a workspace: make this change in one. |
| `crombolo site deploy -o json` stops at its check (`packages/cli/src/commands/site/deploy.ts`) | `counts` and no reasons | `findings` and `problems` beside `counts`, as `site apply` gives them |

The name `Crombolo.Remote.InstallCode` is in other answers too, in `remote.ts` and `remote-changes.ts`. Those are read by whoever sets up a CI job or a site's access, and the name is what they have to write in a group, so it stays there. The builder checks that the back office shows none of them.

**Commands.** None is added. **Operations.** None is added.

## Built

The four as in the table, in shorter words, approved by the maintainer on 2027-01-01.

- **A change made in one step:** `CHANGE_READ_ONLY`, with the button's name in quotation marks, as an answer is plain text.
  - on a screen: This change can’t be edited as it is. Use "Edit in workspace" to go on with it.
  - from a command (`takenWholeByCommand`, asked by the remote protocol): This change can’t be edited as it is. Run `crombolo changes edit "Unpublish Offers"` to make it a workspace.
- **Templates or the site's own code:** `CODE_IN_SITE_REFUSED` in `change-transfer.ts`: It contains templates or site code. You need the permission "Install code on this site" to bring it in. Ask an administrator.
- **Said once:** `saidOnce(title, detail, between)` in `packages/core/src/problem-details.ts`. A detail that begins with the title, as whole words, is given alone. It is used wherever an answer's title and detail are put together as they come: an extension's settings, an import that can't be staged, a workspace that may not be taken elsewhere, and in the command line a hosted site's refusals, `workspace open --from`, `changes stage`, `remote job` and `entries add`. `changes stage` and `entries add` put only a space between the two, so a title without a full stop ran into its detail; they have one now.
- **`site deploy -o json`** has `findings` and `problems` each time, empty where there is nothing to say. Stopped at its check, it ends with 21 as before.

The answer in Main itself ("Main takes changes only from a workspace…") comes with `1119`. Here it is a case in the table of `saidOnce`.

A permission's technical name is left in `remote.ts`, `remote-changes.ts`, `remote-schema.ts` and `maintenance-api.ts`, whose answers are for the command line and CI jobs. No screen calls them. A test refuses such a name in an answer from any other file.

The failing tests: `tests/four-answers.test.ts`, and one each in `tests/site-staging.test.ts` and `tests/site-deploy-cli.test.ts`. The package's answer had the technical name, and a deploy had neither `findings` nor `problems`.

## Acceptance criteria

- [x] Each of the four answers as the maintainer approved it, with a test that failed first.
- [x] No answer that the back office shows has a permission's technical name in it.
- [x] A refusal whose detail begins with its title is said once, wherever the two are put together.
- [x] `site deploy -o json` names each reason it stopped for, and its exit code is as before (21).
- [x] `bun run generate`, as the command's answer is in its reference. Release notes.
