# 1305 — A setting an extension can't start with is not published without a word

**Epic:** I — Hardening · **Priority:** should · **Size:** M · **Release:** 0.120.0 (provisional)
**Depends on:** —

## Story

As someone who publishes a change to an extension's settings, I want to know when the extension can't start with them, so that my site isn't left without it while I believe all is well.

## Context

- **What a person does:** changes an extension's setting in a workspace to one that the extension can't start with, and publishes it, from the back office or with `crombolo workspace publish`.
- **What they see:** "published". The site's servers then start the extension with the new setting, which fails. They take its routes and components off the site, stop the one that was running, and say why in the log, in the health checks and where extensions are listed.
- **What should be said:** that the extension can't start with this, and why.

**Tried:** the publish says nothing of it (found while 1119 was built), and the command ends without looking at the extension, on SQLite and on Postgres (story 1287).

**By reading:** what the servers do afterwards (`startLive`, `packages/server/src/core.ts`). The one that was running is stopped whether or not the new one starts.

**Since** 0.112.0, when a saved setting came to start an extension again with no restart (story 825). Before that it was met at the next restart.

## To decide

**A. The publish tries the extension with its new settings first, and refuses.** It names the extension, the setting that changed and the reason the extension gave. Nothing goes live, and the site keeps the extension it had.

- It costs a second process of the extension, started beside the running one for a moment, and the time it takes to start: up to 30 seconds before it is given up. One is started apart like that already, to ask what it offers (`packages/server/src/extension-offers.ts`).
- An extension that does something outside the site as it starts does it twice.
- A setting that is wrong for a moment only, as a service that is down, stops the whole workspace from being published. There has to be a way to go on.

**B. It is published, and the answer says that the extension is not running and why.** So do the change's page and the command.

- It costs less to build, and no publish is held up.
- The site is without the extension's routes and components until someone reads it and puts the setting right.
- Whoever publishes must wait for the extension to be started, or be told afterwards. With several servers, each starts its own, and one can fail where another doesn't.

## Acceptance criteria

- [ ] A setting that an extension can't start with is dealt with as decided, from the back office and from the command line.
- [ ] What is said names the extension, the setting that changed and the reason the extension gave.
- [ ] The same for a publish at a set time, a release, and an undo that puts an old setting back.
- [ ] An extension that starts slowly, and one that can't be started for another reason than its settings, are each told apart from this.
- [ ] Tried on SQLite and Postgres.
