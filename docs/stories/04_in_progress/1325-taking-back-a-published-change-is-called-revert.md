# 1325 — Taking back a published change is called Revert

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.118.0
**Depends on:** 1119

## Story

As an editor, I want undoing my last step in a workspace and taking back something that is live to have different names, so that I know which of the two I am about to do.

## Context

Asked for by the maintainer, 2027-01-01: "maybe we need to rename the publish undo so it doesn't collide" with the undo of `1324`.

**In the code today,** by reading:

- The back office says *Undo*, *Undo now*, *Undone* and *Undone by* of a published change. In a workspace it says *Undo change* of something else: one item put back as Main has it.
- The command line already has it: `crombolo revert` takes back a published change, and `crombolo workspace undo` is the workspace's.
- Since `1119` a revert is itself a change that is published, as git's is.

## Plan

1. In the back office, the emails and the notices: *Revert*, *Revert now*, *Reverted*, *Reverted by*, "Revert of …". *Undo change* in a workspace stays until `1324` renames it.
2. In the guides, the walkthroughs in both languages, and the docs.
3. **What programs read stays:** field names and states such as `undone`, `undoes` and `undoneBy`, and webhook names.
4. Names already kept with a change ("Undo of …") stay as they were written.

**Decided by the maintainer, 2027-01-01:** it is in 0.118.0, so that `1125`'s release notes, guides and walkthroughs are written and translated once.

## Acceptance criteria

- [x] No screen, email or notice says *Undo* of a published change. A test reads the back office's words for it. `tests/published-change-is-reverted.test.ts` reads every string of the code and the packages' screens, and lists the sentences that may still say *undo*, each with what it is about.
- [x] `crombolo revert` and its help say *revert* throughout. The commands, their flags, their exit codes and their JSON are as they were.
- [x] The API, the webhooks and what an extension reads are as they were. Field names, states, codes and routes are untouched; the sentences in a refusal changed.
- [ ] The guides, the walkthroughs in both languages and the docs say *revert* of a published change, in words approved by the maintainer.
- [x] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`.
- [x] The release notes say that *Undo* is now *Revert*.
- [ ] When the release is cut, the other points under *Unreleased* have been read once, and each that says *undo* of something published says *revert*. The story closes only then.

## Implementation

- **The test first.** `wordsIn` (`tests/support/words-in-code.ts`) reads the strings and templates of a source file, without its comments and code. Before the change the test found 65 sentences that say *undo* of something published: the back office's, the command line's, the server's refusals, *Health* and the settings' descriptions. A sentence added since with *undo* in it fails until it says *revert* or is listed.
- **The back office:** *Revert*, *Revert now*, *Reverted*, *Reverts* and *Reverted by* (`change-undo-model.js`, `change-page-model.js`, `changes-list-model.js`).
- **The change a revert makes** is named *Revert of <name>* (`undoName`). One of a revert is *Revert of Revert of <name>*, as *Undo Undo <name>* was. Nothing reads the name, so those kept before stay as they are.
- **The command line:** `crombolo changes` says *reverted*, *reverts* and *reverted by* in its lines, and `state` in the JSON is still `undone`.
- **An import taken back** with `crombolo site revert` is a published change too, and is reverted. **Left as they were:** a members or users file (`crombolo members revert`, `users revert`), `domains undo`, a restore, *This can't be undone* of a deletion for good, and a workspace's own *Undo change* until `1324`.
- **What an extension at the level *Limited* may do** reads, in the maintainer's words of 2027-01-01: *Works through the site with only the access below. You can see everything it does and revert its changes.*
- **The docs** at the root of `docs/` say *revert*, and the test counts where each still says *undo*. The guides and the walkthroughs wait for the maintainer's approval, with `1125`'s.
- **What `1257` brought** with it, a revert waited for as a job, says *revert* too: “Still reverting…”, “Reverting a change”. The test doesn't read a word alone in small letters, so “undoing…” on the command line was found by reading.
- **A page's history says *current*, and no *draft*:** Main holds none any more, and a workspace said *current* already (`851`). `content history`, `history compare` and `history show --diff` say it in their lines and help. The JSON still has `to: "draft"` and `draft`. The test (`history-cli`, `covered-cli`) came first.
- **A conflict is *resolved*:** the buttons and words on the release and workspace screens, so that the guide and the screen agree. The rest of `1341` stays there.
- **With `1119`, `1087`, `1302` and `1333` merged:** their words say *Revert* too, in `docs/places.md` and `docs/changes.md` as in the code, and so do their tests. *Undo* stays there for a workspace.
- **Two sentences were rewritten by the maintainer, 2027-01-01:** *This replaced the whole site, so only an administrator can revert it.* and *It’s reverted, but the site is still finishing up. It tries again every minute.*
- **`tests/browser/change-undo.browser.ts`** looks for *Revert*, *Reverted by* and *can't be reverted*, now that `1119` is merged.
