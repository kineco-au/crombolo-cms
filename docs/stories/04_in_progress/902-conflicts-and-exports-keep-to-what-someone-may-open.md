# 902 — Conflicts and exports of a workspace keep to what someone may open

**Epic:** I — Hardening · **Priority:** must · **Size:** S · **Release:** 0.116.0
**Depends on:** 893

## Story

As an administrator who limits people to part of the site, I want settling a conflict and taking a workspace away to keep to it, so that a workspace is no way past it.

## Context

Found by reading while building `893`, 2026-12-26; none is reproduced yet. The maintainer asked for every bug found to be fixed in 0.116.0.

1. Settling a page's conflict (`POST …/{key}/conflicts`) asks only that the person works in the workspace, not that they may change that page.
2. A conflict between two workspaces, in a release or beside a scheduled one, shows both values to anyone who may open the workspaces, wherever the item is.
3. The remote protocol's export of a workspace gives all of it to a member who may take changes.

## Acceptance criteria

- [ ] A test shows each first, or the story says why it isn't one.
- [ ] Settling a conflict, of a page, media, a Library item, a blueprint or a file, needs what changing it there needs, in its language too (`887`), here and with `--profile`.
- [ ] A conflict between workspaces names what the person may not open, and gives none of its values, as `893` does in *Changes*.
- [ ] A workspace is exported by who may open all of it. Anyone else is refused before anything is sent, as `content export --all` is (`863`), and told why; so is a push, a pull or a link
      that carries one.
- [ ] What a linked site or a script does today with an administrator's sign-in or a token that may open everything is unchanged.
- [ ] No new command. The docs say so, with tests on SQLite and Postgres and release notes under *Security*.
