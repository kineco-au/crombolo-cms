# 277 — The back office on Umbraco 19

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** XL · **Release:** 1.0
**Depends on:** 235, 596, 630

## Story

As an editor, I want the back office on Umbraco 19's client, so that I get
its fixes and features, shared Library elements in block editors among them,
and Crombolo keeps pace with the client it is built on.

## Context

Found 2026-11-05, planning story `272`. The fork (story `235`) is on Umbraco 18.2.0. Shared Library
elements inside block editors ("Reusable Content of Blocks", PR #22448 and its follow-ups) are only in
19. Their editing UI comes from this move, and story `272`, after it, makes the server take what that
UI saves (decided 2026-11-13).

19.0.0 came out on 2026-12-09. Scanned 2026-12-17 against its tag and the client published to npm: the
client changed in 2,014 files since 18.2.0.

## What the scan found

**Our changes to the client.** A trial replay of the fork's 96 commits onto 19.0.0: 73 apply cleanly and
23 conflict. The trial only counted conflicts: nothing was built, type-checked or opened. Where they meet:

- **The type designer,** refactored in 19: six files of the read-only type (story `501`), and the type's
  header, Settings and Structure views (stories `522`, `526`).
- **The create menus of views, scripts and stylesheets:** their dialogs are gone, so Module and the
  addresses under Content (story `385`) need a new place.
- **Users and groups:** 19 rebuilt the access panels that stories `302` and `339` change.
- **One or two files each:** the code editors, the content and entity workspaces, sections' views, the tree
  row, the block editor, the log viewer, the webhook editor, Languages' menu, a page's Info tab and a
  property's settings.

**Our plugin.** Every module, name, element and extension alias it takes from Umbraco is still in
19, but for those our fork adds and one screen, `Umb.Dashboard.ExamineManagement`.

**Signing in.** 19's client has no tokens: the session is a cookie alone.

- It learns whether someone is signed in, and until when, from `current-user/configuration`, which gains
  `timeoutUtc`. It renews the session at `security/back-office/keep-alive`, and goes to the sign-in page
  with `?ReturnUrl`. Our server has no `keep-alive`, and takes the client's requests by its
  `[redacted]` token cookies.
- `getLatestToken` is deprecated, and goes in 21. Our overview page calls it, and extensions may.
- The command line, the Delivery API's members and other API clients sign in with tokens still.

**The search indexes screen** is a new one, over four new operations. `indexer` and `searcher` are gone.

- A result is a name and an icon, with no score. Its stored fields are in a **Show fields** view the client
  already has, shown only for an index whose provider is Umbraco's own, and read from one endpoint
  outside the contract, `/umbraco/examine/api/v1/{index}/document/{key}`.
- Settings → Search → Search indexes (story `629`) opens the old screen.

**The contract** goes from 513 operations to 516.

| Added | Removed |
| --- | --- |
| Move a folder of data types, document types, media types, member types or blueprints | `indexer` and `searcher`, five operations |
| `document-type/allowed-for-blueprint`, `item/document-blueprint/folder` | `document/{id}/available-segment-options` |
| `element/batch` | `help`, `server/upgrade-check` |
| `search/indexes`, `search/indexes/{alias}`, `search/rebuild`, `search/search` | `POST redirect-management/status` |

- **Users and groups** gain start folders for blueprints, which move from Settings to the Library. Groups gain `hasAccessToInvariantForVariant`:
  whether someone limited to some languages may change what all languages share.
- **Variants have no `segment`,** and the settings about segments are gone, with
  `allowEditInvariantFromNonDefault`, which the new group setting takes over.
- **Items say more:** media its `extension`, collections `hasChildren`, blueprints in the tree their
  `variants`.
- **An index's health** is Healthy, Rebuilding, Corrupted, Empty or Unknown.

**Data type settings** are in new shapes, which is story `630`.

**Dependencies:** UUI 2.2.1 and Tiptap 3.35.1. `external/openid` is gone, and one of our three static
stylesheets changed. The client still builds with Node alone.

## Decisions

Taken 2026-12-17, each asked on its own:

1. **Data type settings are converted to 19's format, first,** as story `630`.
2. **Search indexes is 19's screen, with Show fields.** Our server answers its endpoint, and the fork
   shows it for our indexes. Scores are no longer shown. Keeping 18's screen was the alternative: ours
   to maintain alone.
3. **The search operations go through the search providers,** so they list, search, rebuild and show the
   fields of site search in Typesense (story `596`) as they do the database's.
4. **Who may change shared fields is a setting on each group,** as in 19. The upgrade turns it on for
   groups with every language or the default one, and for administrators, so nobody loses or gains
   anything. Keeping today's rule, the default language, was the alternative: nothing to choose.
5. **Blueprints move to the Library, with a start folder on each group.** The upgrade gives full access to
   groups that have Settings. Start folders are on groups alone, as story `339` has them.

## Plan

1. Put 19.0.0 on `umbraco/upstream`, rebase `umbraco/crombolo`, and settle the 23 conflicts in order.
   Drop the Caching screen's site search hook, which story `629` left unused.
2. Take 19's contract; `coverage:api` then lists what is left to build.
3. Sign-in: `keep-alive`, `timeoutUtc` and `?ReturnUrl`, the cookie accepted on its own with the same
   cross-site checks, and tokens kept for everyone else.
4. The search operations and the Search indexes tab. A provider gains an optional read of what it stores for
   an item, in the interface, the conformance checks, the database's providers and `@crombolo/typesense`.
   Site search is listed beside the two back office indexes.
5. The shared fields setting and blueprint access: one migration, the group files, the group screen, and
   the checks on saving, publishing and every blueprint operation.
6. The other new operations. Remove the translation story `630` made for 18.2's client.
7. The full browser suite, then the docs.

## Acceptance criteria

- [x] `umbraco/upstream` holds 19.0.0, and `umbraco/crombolo` carries every
      Crombolo change rebased onto it, each still its own commit.
- [x] The contract is 19's; `coverage:api` lists nothing new that is unbuilt,
      and each change is handled or listed as a divergence.
- [x] Signing in, two-factor, an identity provider, a session that runs out, another tab and signing out
      work with the cookie alone. The command line and other API clients sign in as before.
- [x] Settings → Search → Search indexes lists, searches and rebuilds the back office's indexes and site
      search, and shows what is stored for a result, with the database and with Typesense.
- [x] A group may or may not change shared fields, in the back office, group files and the command line;
      saving and publishing refuse it otherwise. Nobody's access changes on upgrade.
- [x] Blueprints are in the Library. A group sees and changes those in its start folder alone, set in the
      back office, group files and the command line; groups with Settings keep them all.
- [x] Block values saved by the 18.x client, without layout keys, open and
      save in 19's.
- [x] The vendor, module-graph, outbound and boot checks pass, and the browser
      suite passes.
- [x] `docs/backoffice-hosting.md` names the release, and the release notes
      say what editors will notice.

## Built

2026-12-17, for 0.103.0. How it works is in `docs/backoffice-hosting.md`, `docs/search.md` ("The Search
indexes screen") and `docs/data-model.md`.

- **The fork:** `umbraco/upstream` is `release-19.0.0`, and `umbraco/crombolo` was rebased onto it, so it
  has to be pushed by force once. What it was is kept as `umbraco/crombolo-18.2.0`.
- **Migration 134** (`AddGroupSharedFieldsAndBlueprints`).
- **Signing in** is the session's cookie alone, and a session ends after 80 minutes unused. Tokens are for
  the command line, API users and extensions' clients.
- **Blueprints went to groups with Components** (`structure`), where they were, and to administrators. So
  someone with no blueprint folder who could make a blueprint from a page no longer can.
- **Two more pickers** came with the client: several pages and several members, each with a preset.
- **Found on the way.** A person signing back in after a session ran out waited for ever: the plugin held
  the client's own question of who had signed in until it was answered. Two pickers of one kind on a
  group's screen opened each other's dialog. An editor left while it loaded threw.
- **Found on the demo, after it was closed.** Every page with blocks stored before Umbraco 19 asked to
  discard changes when it was left untouched, since the editor gives a layout its keys as it opens. The
  server now answers with them (`untouched.browser.ts`).
- **Not enforced, as before:** a group's start folder in the Library is not checked by the operations on
  Library items.
- **Tested** on SQLite, Postgres and Typesense, with the integration suites on both databases and the whole
  browser suite, `umbraco-19.browser.ts` being new.
