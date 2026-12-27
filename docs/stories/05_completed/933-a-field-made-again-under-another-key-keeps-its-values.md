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

- [x] Tests show each way Main's field and the file may come to have two keys first: a type made again by its name, in Main and in a workspace; a field removed and made again by its name, in Main, a workspace and a file; an import; `crombolo types property`; for page, block, media, member and form types, and compositions. A workspace opened after shows Main's values, with and without a change of a type, live and draft, in each language.
- [x] A page edited in such a workspace, and published, loses nothing in Main and asks nothing it need not. The story says whether a publish lost text before.
- [x] Story 922's rules stand.
- [x] Sites that have two keys already are put right, and so are workspaces open at the upgrade, without a migration. Two sites that share definition files agree.
- [x] The story says whether 0.115.0 has the fault. Tests on SQLite and Postgres, docs and release notes.

## Implementation

**What was wrong.** A save that gives a type a property with a new key and a name the type has, or had, kept the row and its key. Over the API the file was
written from what was saved, so both had the old key. Where the file was the source, it kept the new one: a field given another `key` in its file, or a type deleted
by a publish and made again in a workspace, whose files are published by a sync. A workspace that changed any type built its copies from the files, so their
`origin_key` named a property Main hadn't, and the field read as empty.

**A publish lost the text.** The page saved in such a workspace was published as the workspace saw it, without the field: Main's draft and live page both lost it, and
nothing was asked, also where only another field was changed.

**What it does now.**

- **Main's property takes the key it is made again under** (`#takeKey`, `content-types.ts`), and workspaces' copies that stood for the old one follow. A property
  that the same save names by its own key is never taken for another of its name.
- **A site where the two are apart already** is put right by a sync, also one that finds the same definitions (`takeFileKeys`), so when the site starts. A dry run changes nothing.
- **What was typed in a copy that stood for nothing** was on the copy's own row. It goes to Main's, still the workspace's alone, where the two are stored alike.
- **A copy whose key Main has not** stands for the property of that name on Main's type (`#standFor`), so a workspace is right before the site's next sync too.
  Story 922's rule for one Main removed is in the same place, unchanged.

**Why the file's key, and not Main's.** Sites that share files each take the key the files have, so they agree. Writing Main's key to the files would give each site
its own, and a production site doesn't write its files.

**Left as it is:** a page already open in a workspace's editor while its field was unseen, and saved after the site is put right, is saved without that field, as
any save that leaves a value out clears it there.

**In 0.115.0:** the same code is there (the sync's key, the kept row, the copy's origin and the values' join), read and not run.

Tests: `tests/field-made-again.test.ts`, on SQLite and Postgres, and `tests/types-gone.test.ts`.
Their `publish` helper took an item's first value as its title, which Postgres answers in no set order; it takes the first by name now.
