# 1309 — Four answers say what a person can use

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 1119

## Story

As someone who is refused something, I want the answer to say what I can do, in words I know and once, so that I don't have to ask or guess.

## Context

Found while `1119` was built, none of them mended there. The new words are provisional, for the maintainer.

| Where | Today | Instead |
|---|---|---|
| A change made in one step is edited (`CHANGE_READ_ONLY`, `packages/server/src/workspaces.ts`) | This change was made in one step, so it can’t be edited as it is. Make it a workspace to go on with it. | This change was made in one step, so it can’t be edited as it is. Use *Edit in workspace* to go on with it. |
| A package with templates or the site's code is brought into a change without the permission (`change-transfer.ts`) | It carries templates or the site's own code, which needs "Install code on this site" (Crombolo.Remote.InstallCode). | It has templates or code of the site's own in it. To bring it in you need the permission "Install code on this site", which an administrator gives to a group. |
| An extension's settings are saved in Main (`keepSettings`, `packages/server/src/bundle-admin.ts`, which puts a refusal's title and detail together) | Main takes changes only from a workspace. Main takes changes only from a workspace: make this change in one. | Main takes changes only from a workspace: make this change in one. |
| `crombolo site deploy -o json` stops at its check (`packages/cli/src/commands/site/deploy.ts`) | `counts` and no reasons | `findings` and `problems` beside `counts`, as `site apply` gives them |

The name `Crombolo.Remote.InstallCode` is in other answers too, in `remote.ts` and `remote-changes.ts`. Those are read by whoever sets up a CI job or a site's access, and the name is what they have to write in a group, so it stays there. The builder checks that the back office shows none of them.

**Commands.** None is added. **Operations.** None is added.

## Acceptance criteria

- [ ] Each of the four answers as the maintainer approved it, with a test that failed first.
- [ ] No answer that the back office shows has a permission's technical name in it.
- [ ] A refusal whose detail begins with its title is said once, wherever the two are put together.
- [ ] `site deploy -o json` names each reason it stopped for, and its exit code is as before (21).
- [ ] `bun run generate`, as the command's answer is in its reference. Release notes.
