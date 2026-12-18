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

## Decided 2026-12-18

- **A server a breaking step has passed answers a holding page,** a short "being upgraded" page with
  503 and `Retry-After`, to every request, reads nothing more from the database, and fails `/health`.
  Serving its cached pages was considered and dropped: a request also reads redirects, members-only
  access, protected media, search, forms and dictionary words from the database, which a breaking step
  may have changed, so cached pages could still fail or open a members-only page. A load balancer sends
  visitors to the new servers; without one, visitors see the holding page until the new release runs.
- **`crombolo upgrade` names the older servers and goes on,** each by name, role and release, saying
  they answer a holding page until replaced. It never waits or refuses for them.
- **No gap before they notice:** before a breaking step, `upgrade` tells the live servers it is about to
  run and waits until each older one has said it now answers the holding page, or has stopped being
  seen, so none reads converted data in the seconds before its next poll.
- Compatible steps change nothing for older servers: they keep serving, read-only, as today.
- **The holding page is the site's own.** Editors make an ordinary page and choose it in Settings, as
  the not-found page is chosen, or from the command line. When a breaking step is announced, and before
  saying it is ready, each older server renders it and fetches through itself everything it refers to:
  stylesheets and what they import, fonts, scripts, icons and public images, the media library's
  included. All of it is held in memory, up to a limit (20 MB to begin with), and served at its own
  address while every other address answers the page. Files on other sites stay links; members-only
  media, and what a script loads only as it runs, are not taken. With no page chosen, or one that fails
  to render, a plain built-in page answers, and `upgrade` says why. `upgrade check` collects it the same
  way, says what it took and its size, and can write the copy to a folder to open beforehand.
- **A holding page per site and language.** It is chosen as the not-found page is (`pages.notFound`): a
  list of rules, `[{ path, host?, culture? }]`, the most specific winning. So each site of several in one
  installation, or each language of a site with a tree per language, has its own. Each older server
  collects every one, each within the limit and all within a total, and answers a request with the one
  its hostname and language match; one with no hostname is the fallback, then the built-in page. The
  page may sit anywhere in the content tree, inside a site or in a tree of its own. `upgrade check`
  lists each with its size.

**Found while planning:** most of the machinery existed (`readsUnsafe` and `behind` in
`packages/server/src/schema.ts`, `crombolo_version` in `server`). The fault in 0.103 was that a server
behind the database emptied its page cache on the `schema` instruction (`onInstruction` in `core.ts`),
then rebuilt it from the converted data; and even without that, its other reads were not safe.

**Found while building:** a framework contract need not move the site's schema state, so `readsUnsafe`,
which is only worked out on a server that is behind, never trips for one. The announcement therefore
stays after a contract has run, naming the new release, and is withdrawn only when no contract ran.

## Acceptance criteria

- [x] Each server records its release in `server` (already so: `crombolo_version`).
- [x] `crombolo upgrade` lists the live servers on an older release, by name, role and release, in its
      output and its JSON (`olderServers`), and never refuses or waits on them beyond the announcement.
- [x] Before a contract, `upgrade` announces it and waits until each older server has said it answers
      its holding page, or has gone unseen for a poll and half a minute; one that never answers (a
      release before this) is named. With only compatible steps it announces nothing.
- [x] An older server told so collects its holding pages, stops its background jobs, and answers every
      request from that copy, with 503 and `Retry-After`, reading nothing more from the database; its
      `/health` fails with `holding: true`. A server on the release the database expects is unaffected.
- [x] A server behind the database no longer empties its page cache on the `schema` instruction.
- [x] The holding page is chosen per hostname or language like the not-found page: in Settings, with
      `crombolo seo set holdingPage`, or `seo.holdingPage` in `crombolo.config.ts`; its stylesheets and
      their imports, fonts, scripts and public pictures are collected through the server, 20 MB a page
      and 100 MB in all, members-only files and other sites' left out. With none, a built-in page.
- [x] `crombolo upgrade holding-page` collects every holding page, lists each with its size and what
      was left out, and `--to` writes the copies to a folder.
- [x] After a contract, every server on the new release reloads its content, and
      `Crombolo.SiteUpgraded` is raised for a CDN to drop its copies.
- [x] `crombolo status` and its JSON show each live server's release, and the Settings health check
      names any server left on an older one.
- [x] `docs/operations.md` and `docs/packaging-and-upgrades.md` describe an upgrade on several servers,
      step by step; the release notes' upgrade notes point at it.
- [x] Unit tests (`tests/holding-page.test.ts`, `tests/upgrade-holding.test.ts`) on both databases,
      with a real server stepping aside. The integration run of an older release beside an upgrade
      (`release:beside`) can only see one step aside once a release with this story is published: the
      next release's `beside` run is the first that can.

## Built

Ahead of `618`, whose dependency was ordering only.

- `packages/data/src/holding.ts`: the announcement and each server's answer, in `key_value`.
- `packages/server/src/schema.ts`: the poller reads the announcement first on every poll and, for a
  later release, steps aside (`holding`) and reads nothing more.
- `packages/server/src/holding-page.ts`, `holding-page-built-in.ts`: collecting and answering; the
  built-in page (a cromboloni, "A new bake is on the way").
- `packages/server/src/upgrade-holding.ts`: what `upgrade` does before and after; `SiteUpgraded`.
- `server.ts`, `core.ts`, `worker.ts`: holding mode, jobs held, health; `remote.ts` `holding-pages`.
- `seo.ts` and the Settings card (`plugin/seo/not-found-page.js`, a second element): `holdingPage`.
- No migration.
