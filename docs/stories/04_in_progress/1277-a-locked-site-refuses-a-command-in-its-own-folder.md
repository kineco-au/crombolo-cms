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

## To settle before it is built

- **Since which release.** By reading, the command line has opened workspaces so since before 0.110.0, and `CROMBOLO_CONTENT` is older than that. `--new` is 0.118.0's. Try `content new` on 0.117.1 with the site locked: there it may have changed what is live.
- **A remote command on a hosted locked site.** By reading, the remote protocol's gate (story 543, `lockGate` in `packages/server/src/remote.ts`) refuses a content write by any route, with the full reason. Try `content new --profile`, `workspace open --profile` and `workspace publish --profile`.
- **What the back office allows on a locked site** of the four commands not stopped, so that each is the same in both.

## Acceptance criteria

- [ ] On a locked site, each command above run in the site's folder is refused before it opens a workspace or writes anything, with the reason and where content is edited. Each has the same exit code.
- [ ] What the environment owns, and a change staged from another site, work as in the back office.
- [ ] Reading commands work, `--dry-run` says what the command would be refused.
- [ ] `workspace open` and `workspace publish` say the reason and where content is edited, in the site's folder and with `--profile`.
- [ ] A test holds every command that takes `--workspace` and `--new` to this, so a new one can't go round it.
