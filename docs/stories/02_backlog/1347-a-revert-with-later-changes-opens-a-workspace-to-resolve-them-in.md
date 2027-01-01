# 1347 — A revert with later changes opens a workspace to resolve them in

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1119, 1302, 1325, 1333

## Story

As an editor, I want to revert a change though the same pages were changed again since, with the later changes brought into a workspace where I choose what to keep, so that I don't have to take each of them back first.

## Context

A revert is refused where something it would put back was changed since: by a later change still standing, or where one was reverted and the item still isn't as it was. The person has to revert the later changes one after the other, last first, or put things right by hand.

The refusal kept a revert from overwriting later work while it went straight into Main. Since `1119` and `1325` a revert is a change that is looked at and published, so it can ask in place of refusing.

The maintainer asked for it on 2027-01-01, as git does it: "Can we have something more like a git solution where the user can bring the subsequent changes into their workspace?" 0.118.0 keeps the refusal, and says what is different (`1302`).

**Example.** *Autumn update* changed the title and the price of *Offers*. *Spring prices* changed the price after it. Reverting *Autumn update* puts the title back by itself. The price is a conflict: as it was before *Autumn update*, or as it is live now.

## Plan

1. **Three sides for each item:** how the change left it, how it was before the change, and how Main has it now. What Main still has as the change left it goes back by itself. What was changed since is a conflict. Where both come to the same there is nothing to do. This is the compare that a workspace has with Main already, with how the change left the item as its base. What the change didn't touch is left as Main has it and is in nobody's way (the maintainer, 2027-01-01: "Can we offer to revert the content and retain the new path?").
2. **With no conflict** *Revert* does what it does in 0.118.0.
3. **With a conflict** it opens a workspace that starts from Main as it is now, holding the revert, with its conflicts to resolve where a workspace's are. It belongs to whoever pressed *Revert*. They can edit anything else in it before they publish.
4. **What is compared:** each field in each language, name, place, order, who may see it, whether it is live, and the files of a change, by line where a workspace's files are.
5. **Who may see a page is never taken by itself** where Main's differs from what the change left: always a conflict, so that no page is opened to more people without somebody choosing it.
6. **Still refused, in words:** what can't be put as two sides, such as taking away a type that pages use, or a page whose parent is gone. Each is listed with its reason as the story is built.
7. **More changes in Main while the workspace is open** are brought in by *Update from Main*, as in any workspace.

**Commands:** `crombolo revert <change>` opens the workspace and names its conflicts, which `crombolo workspace conflicts` and `crombolo workspace resolve` answer. With nobody to ask, as in a script, it says that it opened one and ends with the exit code of a conflict.

## To be settled as it is planned

- **What the two sides are called.** *Before "Autumn update"* and *Keep what's live now* are a first go.
- **Where the workspace opens by itself and where it asks first,** and the design board for that step of *Revert*.
- **An item deleted since,** or deleted by the change and made again since: which sides are offered.
- **Reverting an import** (`crombolo site revert`), which asks with `--force` and `--resolve` today: whether it goes the same way in this story or in one of its own.
- **A revert of a revert** with later changes: by the same rule, tried first.
- **Somebody who may not open a page that a later change touched:** what the conflict tells them.

## Acceptance criteria

- [ ] A title changed by a change and a price changed by it and again since: the revert puts the title back, and the price is a conflict with both sides to choose. Published, Main is as chosen and the later change's other fields are untouched.
- [ ] A change edited only a page's text, and the page was moved since: the text goes back, the page stays at its new path, and nothing is asked. The same for its name, who may see it and whether it is live, where the change touched none of them.
- [ ] A change moved a page, and it was moved again since: which path to keep is asked, and its text goes back either way.
- [ ] With nothing changed since, a revert is as in 0.118.0, with no workspace.
- [ ] A later change that was reverted, with something left different, is a conflict on that alone.
- [ ] A page made members only since is never opened to more people unless somebody chose that side.
- [ ] Name, place, order, whether it is live, each language, a media item's file, a Library item and a code file: each has a test of its own, as a table of cases of a pure function and once through a publish.
- [ ] What is still refused is refused before a workspace is opened, in words that say what to do.
- [ ] Workflows, approvals and rights are asked as for any workspace.
- [ ] `crombolo revert`, `workspace conflicts` and `workspace resolve` do all of it, each with a test.
- [ ] A revert with conflicts is added to the pairs and sequences of operations of `938`.
- [ ] Tested on SQLite and Postgres. `docs/changes.md`, `docs/workspaces.md`, the walkthroughs of going back and the release notes say it.
