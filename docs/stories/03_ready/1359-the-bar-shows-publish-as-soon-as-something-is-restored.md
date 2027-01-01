# 1359 — The bar shows Publish as soon as something is restored

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** none

## Story

As an editor, I want the workspace's bar to show what I have just changed, so that I can publish it without wondering whether it was saved.

## Context

Found 2027-01-01 by following the back-office guides by hand (`1125`), and confirmed by hand. In a workspace, after *Restore* in a page's *History*, the bar goes on saying *No changes yet*, with no *Publish*, until the pointer reaches the bar or the person goes to another screen. The page is restored in the workspace all the same.

## Plan

1. Find what tells the bar after a save, and why a restore doesn't.
2. Look for other operations that leave the bar behind in the same way: a move, a deletion, a sort, a Library item restored. One place tells it for all of them.

## Acceptance criteria

- [ ] A browser test that fails first: after *Restore* the bar counts the change and offers *Publish*, with the pointer left where it is.
- [ ] The same for each operation that step 2 finds.
- [ ] No command and no operation is added, so nothing joins the pairs and sequences of `938`.
- [ ] The release notes say it.
