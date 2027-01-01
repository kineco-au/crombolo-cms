# 1331 — A page's row in the tree is read out in the language it is shown in

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** —

## Story

As an editor who uses a screen reader, I want a row in the tree to be read out by the name it shows, so that I open the page I mean in the language I work in.

## Context

Found 2027-01-01 by axe, in the back office, while the *Languages* button was mended for `1119`. The rule is `label-content-name-mismatch`, serious.

**What happens.** The site has two languages, and a page has a name in each. With Danish chosen under *Site*, the page's row in the Content tree shows its Danish name. Its accessible name is the one in the default language. A Library item's row does the same, in Main and in a workspace.

**Why,** by reading. It is in Umbraco's client, which the fork builds:

- A tree row's `label` is taken from the item's own name (`_label` in `tree-item-element-base.ts`), which is the default language's.
- What the row shows is the name in the language chosen (`_name` in `document-tree-item.element.ts`).
- The same `label` names the row's arrow and its actions button, so those are read out with the default language's name too.

**Why the sweep didn't find it.** Every page it has in the tree has one name. With one name, the two are the same.

## Plan

1. The sweep first: a page and a Library item with another name in Danish, and the two trees opened with Danish chosen. It fails on both rows.
2. In the fork, the row's label is the name it shows, for pages and Library items, and so are the names of its arrow and its actions button. A test beside the element, where the fork has them.
3. See what a row says that has no name in the language chosen: it is to be read out as it is shown.
4. The pin and the line in `docs/backoffice-hosting.md`, as for any change of the fork.

## Acceptance criteria

- [ ] With another language chosen, the row of a page and of a Library item is read out by the name it shows, and its arrow and its actions button name it the same.
- [ ] A row with no name in that language is read out as it is shown.
- [ ] Choosing another language changes what is read out with what is shown, with no reload.
- [ ] The accessibility sweep has a page and a Library item with another name in Danish, and fails without the mend. Nothing is added to its `KNOWN` list.
- [ ] No command or operation is added or changed, so nothing joins the pairs of `938`.
- [ ] Release notes.
