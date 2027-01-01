# 1276 — A log entry names a type made in a workspace

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who reads the audit log, I want an entry to name the type it is about wherever that was made, so that I can tell what somebody did without looking up a key.

## Context

Found by the builder of `1119`, 2026-12-31. A data type made in a workspace is in the log as created, with no name: the log shows its key. An entry is named by `AuditLog.describe` (`packages/data/src/audit.ts`), which looks the key up in Main.

**Read in the code:**

- A workspace's own types are rows of its own with other ids. The key a request names is in `origin_key`, which `describe` doesn't look at. So one made there has no name, and one of Main's that is renamed there has the name Main has.
- A workspace's languages and dictionary items are in its files, `schema/languages.ts` and `content/dictionary.jsonl`, and `describe` looks in Main's tables.
- A template's key is made from its page type's, so it is in no table: a template has had no name in the log in Main either.
- **Since 0.70.0** for types, data types, languages and dictionary items, the release in which a workspace first held them. Until 0.118.0 a type could be made in Main, and was named. From 0.118.0 every one is made in a workspace, so every such entry lacks its name.
- Pages, media, Library items and blueprints made in a workspace keep their key in the table `describe` reads, so they are named. One of Main's that is renamed in a workspace had Main's name until it was published.

## Plan

1. Tests that fail: each kind made, renamed and deleted in a workspace, and `crombolo audit list`.
2. The log is given what the request itself sees: where it is in a workspace, the name comes from the same port the request is answered by.

Nothing is migrated: entries already written stay as they are (below).

## Entries already written with no name

Built as A, and put to the maintainer as a ruling they can overturn.

- **A. They stay as they are,** and show the key, as built. *For:* the log says what was known when it was written, and nobody edits an entry. *Against:* those from 0.70.0 to 0.117.x for work in workspaces stay hard to read.
- **B. The reader looks the key up as it shows an entry with no name.** *For:* no migration, and what is still there is named: a published item is in Main under the same key, and an open workspace's is in its record. *Against:* it is today's name, not the one the thing had, so it has to be shown as such. What was deleted, or discarded with its workspace, still has none, and each page of the log costs more reads.

## Acceptance criteria

- [x] A page type, media type, data type, language and dictionary item made, renamed and deleted in a workspace are each named in the log, by the name each had then. A test for each.
- [x] One of Main's renamed in a workspace has the name it was given there.
- [x] A template is named by its page type, in a workspace and in Main.
- [x] Pages, media, Library items and blueprints made in a workspace are named, with a test for each.
- [x] `crombolo audit list` shows the name.
- [x] No command and no operation is added, so nothing joins the pairs and sequences of `938`.
- [x] `docs/audit-log.md` and the release notes say it.

## Implementation

- **`itemNames`** (`packages/server/src/adapters/audit-names.ts`) asks the site's own ports for the name of a page, media, member or data type, a template, a language or a dictionary item. In a workspace they answer with what it holds.
- **The router** names an entry where the request was answered: in its workspace, before a delete and after anything else. Where the workspace can't be asked again after the change, the entry is named from Main's tables as before, so a change that was made is never answered as failed.
- **A blueprint** was logged as if it were a page (`Document`), its events being a page's. It is `DocumentBlueprint` now, in Main and in a workspace (`loggedAs`, `packages/content/src/events.ts`).
- **A Library folder** deleted for good from the bin was logged as an item (`Element`). It is `ElementFolder` now, as its other entries are.
- **A page, media, Library item or blueprint renamed in a workspace** has its name there (`AuditLog.describeIn`, asked by the two workspace sinks; a blueprint's through `itemNames`).
- **A language** made had no key and no name in the log, in Main as well: the answer to making one carries no key. It is known by its code now (`PostLanguage`, `packages/api-management/src/audit.ts`).
- **Not covered by this:** the entries that commands write for files in a workspace, which name the file (`1252`).

**One key in two workspaces** (found as it landed, by `tests/keys-per-workspace.test.ts`): an item can be made under the same key in two workspaces, or stand in Main and in a workspace that made its own. The log looked its name up by the key alone, so an entry could name another workspace's item. `AuditLog.describe` now answers Main's alone and `describeIn` the workspace's own, then Main's; neither answers another workspace's. The test failed for media, Library items and blueprints as a workspace was published; a page was named right already, and a Library folder is made in Main alone.

Since 0.81.0, by the code, the release in which two workspaces could first hold one key (`436`). Up to 0.101.0 it was every entry of an item changed in a workspace, in Main or by a publish; from 0.101.1 to 0.117.1 a publish named it right, and a change made in a workspace or straight in Main didn't always.

**The wrong name told nobody what they are refused,** by the code. The log is read with the *Settings* section, and whoever has it reads every workspace's entries with their names. An item's own history, which an editor may open, leaves the name out, and the dashboard's recent activity names a page as it is now. So it is no security fix.
