# 1339 — A restart leaves the running site whole until the new server takes over

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As whoever restarts a site, I want every page to answer as before until the new server takes over, and to go on doing so if it doesn't, so that a restart is never an outage.

## Context

Found on 2027-01-01 while `1328` was built: after a restart that failed, the old server was still there and `/health` answered 200, but the home page answered 404.

A server draws its pages from a copy of the components in `.crombolo/components` (`snapshots.ts`). One that started emptied that folder first. `386` mended this for commands run beside a site, and nothing told a restart's new server that it was beside one. The old server didn't write its copy again until a component changed.

## What the tests showed first

`tests/integration/restart-whole.integration.ts` asks for the home page without a pause all through a restart. On the v0.117.1 tag, SQLite, on the smallest site there is:

| Restart | Components | Home page |
| --- | --- | --- |
| Works | As they were | 404 for about 4 ms |
| Works | Changed just before | 404 for about 0.1 s |
| Fails | As they were | 404 for about 12 ms |
| Fails | Changed just before | 404 until somebody mended it |

With the mend, on the same test and machine, every request in all four was answered 200 with the page as it should be. After the restart that failed, the old server went on with the page as it was, and the next restart took the new one.

Tried on that tag, as what somebody can do meanwhile: `crombolo components check` names what would stop the start. After a failed restart, mending what it named and restarting again put the pages back at once. Taking the change back did not, without a restart.

## Plan

1. **A start empties nothing.** What may be cleared is one function of what is in the folder (`goesFrom`, `snapshots.ts`): a copy that isn't in use here, isn't among the newest, and that no server has marked for an hour. Nothing else in the folder is touched, as a site may keep other things there.
   *Not taken:* telling a restart's server that it is beside another, as a command is told. Several servers that share a folder start with nobody to tell them.
   *Not taken:* a folder for each server. A page names its islands' files by the copy's name, and another server of the site may be the one asked for them.
2. **Each server marks the copy it draws from,** as it takes it and every ten minutes or so, with no visitors too.
3. **After a takeover** the old server finishes its requests from its own copy, which stays for an hour.
4. **What a failed start leaves** is never taken on trust. A copy is named by what the components hold, and the next start compares each file before it uses it and builds the islands' browser code afresh.
5. **A server whose copy is gone,** whoever deleted it, writes it again when it next looks.

**What an earlier release does beside this one** (read, not run). A server of 0.117 still empties the folder when it starts. In a restart onto this release it is this one that starts, so that is safe. Where several share a folder, or a site goes back, pages answer 404 as before. A server on this release then writes its copy again at its next look.

**What the folder may grow to.** A restart with the same components adds nothing, as the copy has the same name. One with changed components adds one copy, of 20 MB at the most and far less on most sites. So a site holds what it took in the last hour and three more. What was left when the last server stopped stays until one starts again, as before.

**What else a start clears or rewrites in the site's folder** (read, not run):

- **The back office's own screens** (`.crombolo/site/backoffice`) are built beside and then put in place, with a moment between the old folder going and the new one coming. Only somebody opening the back office in that moment would see it. Left as it is.
- **Types from a schema store** are written over the files that are there, one by one, and only what the store no longer has is deleted. Left as it is.
- **A workspace's preview** has a folder for the workspace, which a server writes afresh when it is first looked at. Two servers that show the same workspace in the same seconds share it. Its copies are now left alone, as Main's are; its source files are still written again, and the preview puts itself right at the next look.
- `restart-pending.json` is cleared only once the new server is up, and keeps what was added meanwhile.

## Acceptance criteria

- [x] Every request for a page is answered as before all through a restart, one that works and one that fails, with changed components and with unchanged ones.
- [x] After a restart that fails, the old server goes on with the code it had, and the next restart that works takes the new code.
- [x] A server that starts beside another on the same folder leaves it its views. `1268` tries it with servers that answer meanwhile, and with a type changed just before: this was its cause too.
- [x] What may be cleared is tried with a table of cases. What nobody has used for an hour goes.
- [x] A copy left damaged, or written by an older release, is put right before it is used, and its islands are built afresh.
- [x] No migration, command or setting. `docs/rendering.md`, `docs/operations.md` and the release notes say it, with what to do on an earlier release.
