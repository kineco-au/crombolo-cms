# 918 — A dictionary file is imported into a workspace

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** 0.118.0
**Depends on:** 895, 1119, 1120

## Story

As someone who works in workspaces, I want to import a file of words into one, so that they are looked at and published with the rest of my work.

## Context

Asked for by people who host Crombolo, 2026-12-27. A workspace holds the dictionary (`392`), and words are made, changed and deleted there one by one. Importing or exporting a
file is refused there, *A dictionary file is imported into Main, for now*, in the back office, the Management API and `crombolo dictionary import`.

**Not a way past the rule, as built:** where Main takes changes only from a workspace, that covers pages, media, the Library, types and code, and
settings. The dictionary and languages are of no kind (`docs/workflows.md`, `684`), so Main takes a word edited by hand there too, not only an import.

**Decided** (2026-12-28): where Main takes changes only from a workspace, that covers the dictionary too, and so does a workflow. It is a breaking change for scripts
that write words in Main, and needs a way through.

Languages aren't covered: `946` makes them settings of the whole site, changed in Main alone.

## Plan

**Today.** A workspace keeps its words in `content/dictionary.jsonl` (`packages/server/src/adapters/workspace-dictionary.ts`). The file's import and export are refused there (`WORKSPACE_REFUSALS`, `packages/api-management/src/document-writes.ts`).
**No** `crombolo dictionary` command takes `--workspace`: not `set`, `rename`, `move`, `remove` or `list` either. `1120` doesn't name the dictionary, so once Main refuses, a script has no way through unless this gives one.
`mainWorkspaceOnly` is gone by then: every site is so.

1. **One import for both places.** `importDictionaryUdt`, `applyDictionaryEntries` and `dictionaryToUdt` (`packages/server/src/dictionary-transfer.ts`) are written on `DictionaryRepository`. They are given what they use of it (read, by name, children, create, change, move),
   which a workspace's words answer too, written as one change. The two refusals go.
2. **The commands:** `--workspace` and `--new` on all of them, by `1120`'s own helper, here and in the remote routes (`remote-content.ts`). `list` and `export` read Main where none is named.
3. **Main refuses:** the dictionary's rows in the table of `1119` and `tests/writers-to-main.test.ts`. What else writes words to Main is put there with why, or moved: `content/dictionary.ts` applied to a site, `site import`, a translation that comes back, an extension's `dictionary.write`.
4. **Workflows:** the dictionary is covered by one, in `areaOfFile`, `workflowKindOfFile`, `kinds-in-main.ts`, the designer and `crombolo workflows`.
5. **The back office:** *Import* and *Export* are shown in a workspace; Main's words are read only. `1114` asks for that and its plan doesn't name the screen, so it is done here.

**Decided by the maintainer, 2026-12-30:** the dictionary is a kind of its own in a workflow, `dictionary`, *Dictionary*, beside *Media*, *Library*, *Types and code* and *Settings*. No workflow covers it at the upgrade, one on *Settings* among them, until somebody ticks it.

**Tests, failing first:** `tests/workspace-dictionary.test.ts` (import, a name already used, undo, export, publish), `dictionary-changes-cli.test.ts`, `every-change-has-a-place.test.ts`, `writers-to-main.test.ts`, the workflow's. SQLite and Postgres.

**What may break:** every script that writes a word to Main; the release notes set the old form beside the new. A 0.117.0 server beside this one still takes a word in Main, as `1119` says of the rest, and can't read a workflow that names a new kind, so none is given it until all are upgraded.

**Order:** with `1119` and `1120` or straight after, before `1124`, and in 0.118.0: without it the dictionary is the one thing people still change in Main. A word made, changed, moved, deleted and imported in a workspace joins the pairs of `938`, among words. Size L, not M: the commands and the rule are most of it.

## Acceptance criteria

- [ ] Importing a file with a workspace chosen puts its words in that workspace, one change to undo there; Main's are as they were until it is published. A name already used is said as in Main.
- [ ] Exporting with a workspace chosen gives the words as it has them.
- [ ] `crombolo dictionary import`, `export`, `list`, `set`, `rename`, `move` and `remove` take `--workspace <name>`, here and with `--profile`; an older site says it can't, with nothing written.
- [ ] The back office offers both in a workspace.
- [ ] A word is made, changed, moved, deleted or imported in Main only as a page is: refused by hand, by the command line and by the API, saying to use a workspace. A
      workflow can cover the dictionary, and then a workspace that changes a word waits for its approval. The release notes say what a script does instead.
- [ ] Tests on SQLite and Postgres, `docs/workspaces.md` and release notes.
