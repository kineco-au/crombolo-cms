# 1278 — A command on a site that was never started says so

**Epic:** Q — A site from the command line · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who has just made a site, I want a command that needs the site's database to say that the site hasn't been started, and how to start it, so that I'm not told about nodes and migrations.

## Context

Tried on SQLite and Postgres at land-118 (e4a3fe628), each command on a site folder of its own that was never started.

**Wrong.** Each ends with 1, saying "This node runs as 'web' and does not migrate, but the database has 188 migration(s) pending. Start the `api` node first, or run `crombolo upgrade`." On SQLite each also leaves a file with nothing in it:

- `workspace list`, `workspace open`, `changes`, `changes check`, `release list`
- `webhooks list`, `search`, `synonyms list`, `site-searches list`, `translation list`, `analytics show`

They ask the site through the remote protocol's routes in their own process (`workSite`, `packages/cli/src/support/work-site.ts`), as a node that serves and never makes a database. After one of them `status` says that a deploy is pending.

**Right, and to be left:**

- `status` says that there is no database, or that nothing is installed in it, and makes none. `audit list` is refused in words, and so is `backup` on SQLite. On Postgres `backup` writes a file of the empty database.
- What reads the site's files alone: `types list`, `forms list`, `workflows list`, `languages`, `components list`, `assets list`, `site show`, `webhooks events`.
- What needs a person says so first: `inbox`, `approvals list`, `tokens list`, `entries list`.

**Works, by making the site's database as `start` does:** `content find`, `content show`, `content check`, `users list`, `members list`, `jobs list`, `events status`, `health`, `dictionary list`, `media list`, `extension list`, `recycle-bin list`, `index list`, `maintenance status`, `api-client list`, `types sync`, `site export` and `content new`. A command that only reads makes a database and its administrator. That is how it has been, and isn't this story's to change.

**`components intercept`** tries an action on an empty site in memory where there is no database (story 728, 0.108.0). It looks only for a missing SQLite file (`siteToTry`, `packages/server/src/site-to-try.ts`), so on Postgres it meets the same message. This is by reading.

**On Postgres** the same eleven commands gave the same message. The database is there and empty, so "never started" can't be told by a missing file. It is told by a database with no migration run.

## To settle before it is built

- **What the commands under "Wrong" do:** say that the site hasn't been started, or make the database as the others do. The first is what this story asks.
- **The sentence**, for the maintainer: "This site hasn't been started yet, so it has nothing to show. Start it with `crombolo start`."

## Acceptance criteria

- [ ] Each command under "Wrong" says that the site hasn't been started and how to start it, with one exit code, on SQLite and on Postgres.
- [ ] It leaves no database file behind.
- [ ] A site that was started and waits for an upgrade still says that, as now.
- [ ] `components intercept` tries an action on a site never started on Postgres as on SQLite.
- [ ] A test holds every command that opens the site in its own process to this.
