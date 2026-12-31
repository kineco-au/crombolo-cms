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
- Pages, media, Library items and blueprints made in a workspace keep their key in the table `describe` reads.

## Plan

1. Tests that fail: each kind made, renamed and deleted in a workspace, and `crombolo audit list`.
2. The log is given what the request itself sees: where it is in a workspace, the name comes from the same port the request is answered by.

Nothing is migrated: entries already written stay as they are, unless the maintainer decides otherwise (below).

## Acceptance criteria

- [ ] A page type, media type, data type, language and dictionary item made, renamed and deleted in a workspace are each named in the log, by the name each had then. A test for each.
- [ ] One of Main's renamed in a workspace has the name it was given there.
- [ ] A template is named by its page type, in a workspace and in Main.
- [ ] Pages, media, Library items and blueprints made in a workspace are named, with a test for each.
- [ ] `crombolo audit list` shows the name.
- [ ] No command and no operation is added, so nothing joins the pairs and sequences of `938`.
- [ ] `docs/audit-log.md` and the release notes say it.
