# 933 — A field made again under another key keeps its values in every workspace

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.116.0
**Depends on:** 903, 928

## Story

As someone working in a workspace, I want every page to show there what it has in Main, so that nothing looks empty, or is emptied, because its type was once deleted and made again.

## Context

Found by story 926's tests. A page type is deleted by a publish, then made again by its name in a workspace, with a page, and published. Main keeps the field it had, with its key, since
a new key with the name of one the type has is that field coming back. The definition file has the new key. A workspace that then changes any type builds its own from the files, so
its copy stands for a key Main has no field of, and the page there shows no values though Main has them.

## Acceptance criteria

- [ ] Tests show each way Main's field and the file may come to have two keys first: a type made again by its name, in Main and in a workspace; a field removed and made again by its name, in Main, a workspace and a file; an import; `crombolo types property`; for page, block, media, member and form types, and compositions. A workspace opened after shows Main's values, with and without a change of a type, live and draft, in each language.
- [ ] A page edited in such a workspace, and published, loses nothing in Main and asks nothing it need not. The story says whether a publish lost text before.
- [ ] Story 922's rules stand.
- [ ] Sites that have two keys already are put right, and so are workspaces open at the upgrade, without a migration. Two sites that share definition files agree.
- [ ] The story says whether 0.115.0 has the fault. Tests on SQLite and Postgres, docs and release notes.
