# 1277 — A site with its content locked refuses a command in its own folder as the back office does, and says why

**Epic:** Q — A site from the command line · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As someone at the command line of a site that takes its content by change, I want a command that changes content refused before it starts, with where the content is edited, so that I don't do work that can never be published there.

## Context

With `CROMBOLO_CONTENT=locked` the back office opens no workspace: "This site takes its content by change: a workspace is opened where its content is made." Tried in such a site's own folder, on SQLite at land-118 (e4a3fe628):

**A command that names a workspace with `--new` opens it, and changes content in it.** `workspace publish` then refuses it, so the work can't go live. Each of these did so: `content new`, `update`, `unpublish`, `copy`, `move`, `sort`, `delete`, `bring-back`, `rollback`, `access clear`, `blueprint new`, `media folder new`, `media import`, `types new`, `assets new`.

**A command that is refused for something else may have opened the workspace first:** `content access set` with no such member group, and `media update` with no such file, left an empty one behind.

**Refused already, but not told why.** The site's reason is lost on the way, as `said` in `packages/server/src/remote-workspaces.ts` reads `message` and a lock's refusal has `title` and `detail`:

| Command | Exit | What it says |
| --- | --- | --- |
| `workspace open` | 6 | It was refused |
| `workspace publish` | 22 | The workspace cannot be published |
| `synonyms add` | 6 | It was refused |

**Not stopped, and to be looked at:** `languages add`, `dictionary set` and `remove`, `workflows new`, `release new`. They change the site itself with no workspace. Some are the environment's own, and stay open in the back office too.

**Why.** Such a command opens its workspace in its own process (`openedHere`, `packages/cli/src/support/in-workspace.ts`, then `openNamed`, `packages/server/src/command-place.ts`), and never by the route that has the lock. `refuseWhereLocked` is there for it, and only `seo set` calls it.

## Settled

- **Since which release.** `CROMBOLO_CONTENT=locked` never held a command in the site's own folder. Tried on 0.117.1, where a command changes Main: `content new /Home --type landing --set title=Home --publish` published the page on the locked site, and `media folder new`, `dictionary set` and `languages add` each made their change. `workspace open` was refused, with "It was refused".
- **A remote command on a hosted locked site** was refused before it wrote anything, as read, with the full reason. It ended with 6.
- **What the back office allows** of those not stopped: it refuses a change to the dictionary, to languages and to a workflow, and makes a release. So the commands do the same.

## Built

A command that changes something asks whether the site takes changes as it names its workspace, before it looks for one or opens it (`mayWrite` of `WorkspaceAsker`, `packages/server/src/command-place.ts`). One that takes no workspace asks as it starts. All are refused by `refuseWhereLocked`, in these words:

> This site takes its content by change. This site's content is edited at https://edit.example.com. Changes reach it from there.

With no `CROMBOLO_CONTENT_EDITED_AT` it says instead: "Its pages, media, types and code are changed where they are made, and arrive here when that change is applied." Each ends with 8, in the site's folder and with `--profile`. A hosted site's refusal now has the code `content-locked`, by which the command line knows it.

**Refused, all with that sentence:**

- with a workspace, whether it is there or `--new` makes it, and in a dry run:
  - `assets new`, `components new`
  - `content access clear` and `set`, `content block add`, `move`, `remove` and `update`, `content blueprint new` and `remove`, `content bring-back`, `copy`, `delete`, `move`, `new`, `publish`, `rollback`, `sort`, `unpublish` and `update`, `content menu add`, `move` and `remove`
  - `extension settings`, `commerce match`
  - `forms new` and `remove`
  - `media access set`, `media delete`, `folder new`, `import`, `move`, `rollback` and `update`
  - `seo set` and `unset`, `synonyms add`, `remove` and `update`
  - `types new`, `remove`, `rename` and `update`, and each of `types property` and `types tab`
- with none: `dictionary import`, `move`, `remove`, `rename` and `set`; `languages add`, `remove` and `update`; `workflows new`, `remove` and `update`, and `workflows stage add`, `remove` and `update`; `domains set`, `clear` and `undo`; `recycle-bin restore`; `content history keep`; `users groups new`, `remove` and `update`, and `users groups access set` and `clear`
- by the site's own routes, which refused them already and now say why: `workspace open`, `workspace publish` of one opened before the site was locked, and `revert`

**User groups** are content to the back office too, unless `groups.managedBy` names who keeps them outside the site (story 552). Then nobody changes one here, and the command says what the back office does: "This site's user groups are defined outside it: create, change or remove them there."

A command given something wrong is told that first, such as a page with no type.

**Left as they are:**

- `site apply`, `site import` and `site deploy`: a package goes in as a change staged from another site does, which is how a locked site takes its content.
- `release new`, `workflows on` and `off`, `recycle-bin empty`, `types sync`, `domains apply`, and a setting that is the site's own, such as `seo set indexable false`.
- Everything that only reads.

**Not in this story:** `pull` into a locked site, which replaces it. `1222` asks the maintainer what it does.

The failing test: `tests/locked-site-cli.test.ts`, which takes its list from the commands themselves, so a new one that takes `--workspace` and `--new` is held to this. All 56 opened their workspace or weren't refused, and so did the 15 beside them. The user groups' commands and `content history keep` were added after, each tried on a page first: they made their change before, and are refused now.

## Acceptance criteria

- [x] On a locked site, each command above run in the site's folder is refused before it opens a workspace or writes anything, with the reason and where content is edited. Each has the same exit code.
- [x] What the environment owns, and a change staged from another site, work as in the back office.
- [x] Reading commands work, `--dry-run` says what the command would be refused.
- [x] `workspace open` and `workspace publish` say the reason and where content is edited, in the site's folder and with `--profile`.
- [x] A test holds every command that takes `--workspace` and `--new` to this, so a new one can't go round it.
