# 532 — Every row of Components has its own icon and a count

**Epic:** U — The Components tab · **Priority:** should · **Size:** S
**Depends on:** 524, 525

## Story

As someone looking after a site's components, I want every row at the top of the Components
tree to look the same, with its own icon and how many items it holds, so that I can tell the
rows apart and see at a glance what the site has.

## Context

Content types, Media types, Member types and Data types each show their own icon and a count
of every item in every folder, folders left out. Forms, Workflows and Document Blueprints show
a folder icon, and they, with Shared code, show no count.

Forms and Workflows are `definition-tree.js`. Shared code is `shared-code.js`, which opens
Umbraco's partial-view, stylesheet and script trees. Document Blueprints is Umbraco's own tree
in the vendored client, whose root row takes the folder icon.

## Decisions (2026-12-07)

- **Document Blueprints is changed in the fork,** not replaced by a plugin row: its root gets
  its own icon and the count, and stays Umbraco's row.
- **The server counts.** The root of the blueprint, partial-view, stylesheet and script trees
  says how many items it holds in every folder below it, so one request gives the same count
  as the other rows.

## Acceptance criteria

- [x] Forms, Workflows and Document Blueprints each show an icon of their own at the root,
      none of them a folder and none another row's.
- [x] Every row at the top of Components shows a count of every item below it, folders left
      out: Forms, Workflows, Shared code and Document Blueprints as the others already do.
- [x] The tree roots' count is covered by tests on the server, and the rows' counts by the
      plugin's unit tests.
EOF
python3 - <<'E'
p='docs/stories/README.md'; s=open(p).read()
a='''### Epic U — The Components tab

Every story in this epic is done: see [`completed.md`](completed.md).'''
assert s.count(a)==1
s=s.replace(a,'''### Epic U — The Components tab

Its other stories are done: see [`completed.md`](completed.md).

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `532` | Every row of Components has its own icon and a count | should | S | in progress | 524, 525 |''')
open(p,'w').write(s)

## Implementation

- **Forms and Workflows** (`definition-tree.js`): the root row takes the tree's own icon,
  Forms now `icon-notepad` (Data types keeps `icon-autofill`), Workflows `icon-mindmap`, and
  a count of the tree it loaded (`countIn`).
- **The server** answers the root of the blueprint, partial-view, stylesheet and script trees
  with `count`, walking the tree it serves (`document-blueprint.ts`, `file-systems.ts`), so it
  counts what the tree shows: a workspace's own, and in Shared components without the
  definitions listed in their own rows.
- **Shared code** (`shared-code.js`, `shared-code-count.js`) adds up its three roots' counts,
  in the open workspace, again when definitions change.
- **The fork** (`2dd8fb06`, `c016e664`): a tree root given a `count` draws it beside its name,
  the tree request manager keeps it, and Document Blueprints' root has `icon-blueprint`.
- **Tests:** `tests/content-editing.test.ts` and `tests/file-systems.test.ts` (the roots'
  counts), `tests/shared-code-count.test.ts`; `tests/settings.test.ts` lets an empty root
  answer with a count of 0.
