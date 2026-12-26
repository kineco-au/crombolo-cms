# 918 — A dictionary file is imported into a workspace

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M
**Depends on:** 895

## Story

As someone who works in workspaces, I want to import a file of words into one, so that they are looked at and published with the rest of my work.

## Context

Asked for by people who host Crombolo, 2026-12-27. A workspace holds the dictionary (`392`), and words are made, changed and deleted there one by one. Importing or exporting a
file is refused there, *A dictionary file is imported into Main, for now*, in the back office, the Management API and `crombolo dictionary import`.

**Not a way past the rule, as built:** where Main takes changes only from a workspace, that covers pages, media, the Library, types and code, and
settings. The dictionary and languages are of no kind (`docs/workflows.md`, `684`), so Main takes a word edited by hand there too, not only an import.

**To decide when planned:** whether that setting, and a workflow, should cover the dictionary and languages as well, since a workspace holds both. If so, it is a breaking change for scripts
that write words in Main, and needs a way through.

## Acceptance criteria

- [ ] Importing a file with a workspace chosen puts its words in that workspace, one change to undo there; Main's are as they were until it is published. A name already used is said as in Main.
- [ ] Exporting with a workspace chosen gives the words as it has them.
- [ ] `crombolo dictionary import` and `export` take `--workspace <name>`, here and with `--profile`; an older site says it can't, with nothing written.
- [ ] The back office offers both in a workspace.
- [ ] Tests on SQLite and Postgres, `docs/workspaces.md` and release notes.
