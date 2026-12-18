# 636 — Servers on an older release step aside during an upgrade

**Epic:** B — Packaging and upgrades · **Priority:** must · **Size:** M · **Release:** 1.0
**Depends on:** 618

## Story

As someone upgrading a site that runs on several servers, I want the upgrade to know which servers are
still on the old release, and those servers to stop doing harm until they are restarted, so that an
upgrade needs no restarts by hand and shows nobody broken pages.

## Context

Upgrading to 0.103 meant restarting every server. Migration 131 changed how data type settings are
stored, and a 0.102 server still running went wrong once it reloaded its content: single pictures
and single links came out in their stored form, and it refused to start again on the upgraded
database. Nothing told the operator which servers were still on 0.102, and nothing stopped them
serving.

Each server already records itself in `server` (`liveNodes`, `packages/data/src/cluster.ts`), and a
server already starts on a database that is ahead of it by compatible steps alone
(`packages/data/src/migrations.ts`). What is missing is the server's version in that record, and what
a running server does when a step it cannot follow lands under it.

Making most releases safe to run beside the last is a separate idea:
[`../../proposals/upgrades-beside-the-last-release.md`](../../proposals/upgrades-beside-the-last-release.md).
This story makes every upgrade safe whether or not a release manages that.

Story `623` warns when two back-office servers run at once; this one counts every role, `web` included,
as `web` servers were the ones that went wrong.

## Decisions to make before starting

- **What `crombolo upgrade` does while older servers are live and a step would break them:** wait for
  them to stop, up to a limit, then refuse; or refuse at once. Either way `--force` goes ahead.
- **What an older server does once it has stepped aside:** keep serving the pages it already holds and
  refuse back-office changes, or answer with a holding page.

## Acceptance criteria

- [ ] Each server records its release in `server`, beside what it records already.
- [ ] `crombolo upgrade` lists the live servers on an older release, by name, role and release.
- [ ] When a step would break them it does as decided above, and `--force` goes ahead; when every step
      is compatible it goes ahead and says nothing.
- [ ] A running server that finds a step under it it cannot follow stops reloading content from the
      database, refuses back-office changes with a message saying the site is being upgraded, and keeps
      serving as decided above.
- [ ] Its `/health` then fails, so a host restarts it on the new release; one that is starting, or is
      on the release the database expects, is unaffected.
- [ ] After a step older servers cannot follow, every server on the new release reloads its content,
      and the CDN is told to drop its copies where one is set up.
- [ ] `crombolo status` and its JSON show each live server's release, and the Settings health check
      names any server left on an older one.
- [ ] `docs/operations.md` and `docs/packaging-and-upgrades.md` describe an upgrade on several servers,
      step by step; the release notes' upgrade notes point at it.
- [ ] Unit tests on both databases; an integration test runs an older release's server beside an
      upgrade and sees it step aside.
