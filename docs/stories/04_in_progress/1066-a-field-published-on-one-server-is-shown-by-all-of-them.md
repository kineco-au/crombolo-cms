# 1066 — A field published on one server is shown by all of them

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** 1001, 1028

## Story

As somebody running a site on several servers, I want a type or field published in the back office to work on all of them, so that visitors see what was published without a restart.

## Context

Reported by people who host Crombolo, 2026-12-29, on 0.116.0, reproduced by them with two servers on one SQLite file. The cause is confirmed in the source; not yet reproduced here.

A page type with a text field, its template and a page are published on one server. Opened through another server on the same database, the page is a 200 with its name and the template's own words, and **nothing for the field**. It stays so until that server is restarted, and its `/health` says `ok: true` and `content.behind: false`.

A publish raises the version of Main's definitions, and a new field is stamped with it (`since`). The server that took the publish moves its own version on (`boot.nodeState`, `packages/server/src/workspace-schema.ts`, "This node runs the new state from here"). No other server does: each keeps the version it read as it started. What reads a page leaves out each field newer than the server (`isPending`, `packages/data/src/pending.ts`). That rule is meant for a deployment, whose newer files an old server hasn't got. Here no newer files are on their way.

The same makes such a server **behind**: a publish of types through it is refused (`1001`, `1028`), an `api`, `all` or `worker` server refuses writes, and a `web` server stands aside at the next contract or purge. `1001` left that as it was, *until it is deployed again*.

Not tried: whether a type or language saved directly in Main, an upload of definitions, a site replaced or imported, and an undo do the same.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] A test with two servers on one database shows the missing field, and the refused write, on SQLite and Postgres.
- [ ] A version raised by a publish, a direct save, an upload, an import or an undo is taken up by every running server of the same release within seconds, with no restart: its pages show the new fields and no longer show removed ones, it isn't behind, and it takes writes and publishes.
- [ ] A deployment whose files are newer is as it was: a field stays pending on a server that hasn't got them, and `since` still holds. How the two are told apart is written in `docs/schema-as-code.md`.
- [ ] Until a server has caught up it keeps no page rendered without the field, in its own caches or in one in front of the site.
- [ ] A server started with no `schema/` at all, and one with its own disk, follow too; one with its own disk doesn't put its older files back over the newer definitions, then or when it restarts.
- [ ] `/health` says that a server is catching up while it is, and never `behind: false` while it leaves a published field out.
- [ ] The docs on running several servers say how a published definition reaches them.
- [ ] No operation is added, so nothing joins the pairs and sequences of 938.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
