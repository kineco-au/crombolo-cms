# 708 — A webhook belongs to the environment it is on, and nothing carries it

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** —
**Depends on:** 669, 670

## Story

As a host or operator who subscribes to a site's events with a webhook, I want to make and
change that webhook on any site, including one whose Main takes changes only by a merge, and
never have it carried to another copy of the site, so that each environment calls only its own
endpoints and the host keeps hearing the site's events.

## Context

Found by another session while running 0.106.0 on a host with `mainMergeOnly` set.

- **Under merge-only, every webhook write is refused**, whichever way the webhook is kept:
  `POST`, `PUT` and `DELETE /webhook…` answer 409, *Main takes changes only by a merge*
  (`Covered`, `{ mergeOnly: true, kind: 'settings' }`). Moving a webhook between its stores
  (`webhooks/:key/store`) is refused too. The gate (`kinds-in-main.ts`, `SETTINGS_WRITE`; the
  router's scope hook in `server.ts`) looks at the operation alone, never the store.
- **A webhook kept in this environment can't go through a workspace either.** The webhook port
  isn't workspace-aware, and the webhook operations ignore the workspace header. So under
  merge-only nobody can make, change or delete one. A host that registers its own webhook on
  each site can't do so on a new site.
- **A webhook kept with the files travels** with `schema/`: deploys, the site file and site
  replace, push and pull, the schema zip, changes from another copy, and workspace merges. A
  webhook names one environment's endpoint and secret, so carried anywhere it makes that copy
  call the first copy's endpoints. A pull from production into development would send
  development's publishes to production's search indexer, CDN purge and hooks.
- **A webhook kept in this environment** (the database, headers sealed with
  `CROMBOLO_SECRET_KEY`) is already carried by nothing.
- **The command line handles files only.** `crombolo webhooks new`, `update` and `remove` edit
  `schema/webhooks/*.ts` locally, and refuse a webhook kept in this environment (*is kept in
  this environment only, so it is changed in the back office*). Under merge-only they refuse
  without `--workspace`.
- **A webhook reported gone after the upgrade** turned out to be a new site's first look for
  one it had never had. A site replace keeps a webhook kept in the database: it works in place
  and never touches the webhook tables. No test says so yet.

## Decision

Maintainer, 2026-12-21:

1. **Nothing the CMS moves between copies carries a webhook:** a workspace merge, a change from
   another copy, push and pull, a site export or replace (a site package), the schema zip and a
   content bundle. A replace or a pull leaves the target's own webhooks as they were. It
   neither removes nor overwrites them.
2. **A webhook is written straight to the environment it is on,** merge-only or not, and no
   workspace holds one. It is the environment's own, as a page's hostnames are. The CLI's
   `webhooks … --workspace` goes. A webhook write in a workspace's tab is written to the
   environment, as it is now without merge-only.
3. **The command line manages a running site's webhooks,** locally or through a remote
   profile: make, update, list, show and delete, with the endpoint, events, content types and
   headers. A secret is read from standard input or an environment
   variable, never an argument.

4. **No workflow covers webhooks.** A workflow naming Settings (story 684) keeps covering the
   other settings. A webhook write is made by whoever may change webhooks, and audited as now.
5. **The files store goes.** Every webhook is kept in its environment's database:
   - **The database store is always offered.** A header given as an `env:` reference is
     stored as the reference and read when the webhook is sent, so it needs no key. A typed-in
     secret is sealed with `CROMBOLO_SECRET_KEY` as now, and without the key it is refused,
     naming the setting.
   - **An upgrade step** moves each `schema/webhooks/*.ts` into that environment's database as
     it is, keeping its key. Files can hold only `env:` references, so it never needs the key.
     It is a migration, and its `release` is the version it ships in.
   - **A file left in `schema/webhooks/` afterwards is ignored.** `crombolo status`,
     `upgrade check` and the start-up log name each one, saying to delete it from the
     repository. Nothing is refused, so a deploy that still has the files changes nothing.
   - **`webhook()` in `@crombolo/crombolo/schema`,** the "Where it's kept" panel and
     `webhooks/:key/store` go. The command line's webhooks commands work on the running site
     (decision 3), not on files.

## Acceptance criteria

- [x] Under merge-only, a webhook is made, updated and deleted through the Management API, the
      back office and the command line. A page change is still refused.
- [x] A workspace merge, a change from another copy, push and pull, a site export and replace,
      the schema zip and a content bundle carry no webhook. The target's own
      webhooks are left as they were. A test for each, a site replace keeping the target's
      webhooks among them.
- [x] The webhook fires on the environment it was made on, as before.
- [x] `crombolo webhooks` makes, updates, lists, shows and deletes a running site's webhooks,
      locally and remotely, with secrets never on the command line.
- [x] A workflow naming Settings holds no webhook write.
- [x] The upgrade step moves each file webhook into the database, keeping its key, events,
      content types and `env:` headers, and it fires as before. A file left afterwards is
      ignored and named by `status`, `upgrade check` and the start-up log.
- [x] Without `CROMBOLO_SECRET_KEY`, a webhook with `env:` headers is made and fires; a
      typed-in secret is refused, naming the setting.
- [x] `workspaces.md`, `webhooks.md`, `content-transfer.md` and `workflows.md` say a webhook is
      the environment's own and is carried by nothing; `schema-as-code.md` drops webhook files. The list of what is "true of exactly one
      environment" names webhooks.
- [x] The release notes carry it, with an upgrade note: a site that relied on push, pull or a
      replace to bring its webhooks sets them up on each environment; `schema/webhooks/` is moved
      into the database at the upgrade and then deleted from the repository; the migration is
      listed.

## Implementation

- **Migration 151, `KeepWebhooksInTheDatabase`** (`packages/data/src/schema/webhooks-in-database.ts`,
  release 0.107.0): adds `webhook.payload` and `webhook.header_references`, takes each open
  workspace's copy of a file in `schema/webhooks/` out (`webhookChangesInWorkspaces` names them for
  `crombolo upgrade check` first), and leaves `Crombolo.Webhooks.FilesToMove` in `key_value`. A
  migration is given only the database, so the move itself is `moveWebhookFiles`
  (`packages/server/src/webhook-files-moved.ts`), run by `installDatabase` right after the
  migrations: each file is read statically as before, saved under its key unless the database has
  that key, content types resolved by alias (database, then the site's definitions, else
  `unknown:<alias>` so a narrowed webhook never widens), and the marker cleared in the same
  transaction. Rewinds: `undoWebhooksInDatabase` (called by `undoMergeChoices`), the integration
  test's `WEBHOOKS_IN_DATABASE_REWIND`, and the state lists of five tests.
- **Headers:** `env:` references go in `header_references`, plain JSON, read at send time; typed-in
  values stay sealed in `headers`. A row from before whose sealed blob holds `env:` references is
  split on its next save. Without `CROMBOLO_SECRET_KEY` a typed-in value is refused
  (`SECRET_NEEDS_KEY`); a row sealed with a key the server has not got cannot be changed
  (`SEALED_UNREAD`) and its deliveries fail saying why.
- **Carried by nothing:** `isListedSiteFile` refuses `schema/webhooks/` (changes, workspaces, push,
  pull and reconcile all ask it); `wholeSchema` skips it in a site export; a replace keeps the
  target's `schema/webhooks/` (`keepWebhookFiles` in `bundle-sections.ts`) and never touches the
  webhook table; `schemaPathOf` no longer accepts `webhooks/` (schema zip, `schema/edits`).
- **No gate:** `SETTINGS_WRITE` in `kinds-in-main.ts` matches redirects only; `webhook` left
  `KIND_OF_AREA`; the `webhooks/:key/workflows` route is no longer kinded; the store route and
  `webhook-storage.js` (the *Where it's kept* panel) are gone.
- **Remote protocol:** `webhooks` capability (`remote-webhooks.ts`): list, show, make, change,
  delete, Settings section, audited, typed-in headers masked.
- **CLI:** `crombolo webhooks list|show|new|update|remove` use `workSite` (local in-process or
  `--profile`). Secrets by `--secret-header NAME` (stdin, one line each) or `--secret-env
  NAME=VARIABLE`; `--header` takes only `env:` references. `--payload`, `--workflow` and
  `--remove-workflow` added; `--workspace` gone. `site show` reads webhooks from the database.
- **`webhook()`** stays exported from `@crombolo/crombolo/schema`, `@deprecated` and inert: the
  move reads files without running them, but a site's own type check would fail on a leftover
  file importing it.
- **Next.js template and `harbourstone-next`:** `schema/webhooks/nextRevalidate.ts` is gone;
  `dev.ts` (`NEXT_DEV` in `templates.ts`) makes the webhook with `crombolo webhooks new` once the
  CMS answers, treating a conflict (exit 6) as already made.
- **Tests:** `tests/webhooks-in-database.test.ts` (the move, a key already there, a broken file, a
  leftover named, a workspace's change taken out, not listed, not in the schema zip); a replace
  keeping the target's webhooks and an export carrying none (`site-replace.test.ts`); merge-only
  webhook writes through the API, the plugin route and the CLI (`main-merge-only.test.ts`);
  without the key (`webhooks.test.ts`); the CLI on the running site, secrets from stdin and a
  variable, and `status`/`upgrade check` naming a leftover file (`workflows-webhooks-edit.test.ts`).

