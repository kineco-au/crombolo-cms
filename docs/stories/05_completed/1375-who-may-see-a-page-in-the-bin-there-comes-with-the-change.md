# 1375 — Who may see a page in the bin there comes with the change

**Epic:** I — Hardening · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 1077

## Story

As somebody with pages for members, I want a page I close and delete to be for them on every site that takes my changes, so that restoring it there doesn't show it to everybody.

## Context

Found by twenty minutes of random sequences on SQLite, seed 617021807. 0.117.0 to 0.117.2 have the same code.

- **Binned in Main first:** a workspace closes a page to members and bins it, and the page is binned in Main before the workspace is published. The change then holds who may see the page and no deletion. The other site took the rule only beside a deletion, so it answered “"Uses" isn’t deleted here, so who may see it stays as it is.”, though the page was in its bin. Restored there, the page was for everybody.
- **A linked workspace** that had pushed the deletion before, and then closed the page too, sent the rule with nothing else to stage. It was left out, and nothing said so.

## Acceptance criteria

- [x] A test shows each fault first, on SQLite and Postgres.
- [x] A rule is taken where the page is in the other site's bin and stays there, whether or not the change deletes it, and where a change before it bins it in the same workspace.
- [x] A page with a rule of that site's own, or one changed there since, keeps it, and is a conflict that names the page.
- [x] A page that isn't in that site's bin, and doesn't go there, keeps who may see it, as `1077` has it.
- [x] Two linked workspaces agree on who may see a deleted page, whichever was pushed first.
- [x] The release notes have it under `### Security`, with what to look at.
- [x] No operation is added, and no `crombolo` command.

## Implementation

- **`stageRule`** (`change-transfer.ts`) asks only whether the page is in the bin here and stays there, or goes there (`goesHere`). It still takes the rule only over the one the change found.
- **Linked workspaces** (`linked-state.ts`): `linkedStateOf` has the rule as `@access` beside `@deleted`, and `reconcile` answers the rules to stage. Where the two had agreed on one and this end still has it, the new one goes over it. Otherwise it goes only over what the other end found. One that can't be put there isn't agreed, so each exchange says it again.
- **A deletion that waits for an answer** keeps the rule with the conflict (`rule`), and *theirs* stages both.
- **What two workspaces agreed on an earlier release** lacks the rule, so the first exchange after the upgrade sends it.

**The neighbours, looked at:**

- **A rule taken away** goes the same way: the page is then for everybody on both sites. Over a rule of the other site's own it is a conflict.
- **A member group the other site lacks** is named in a note, as before. Nobody is in it, so nobody sees the page.
- **A page deleted for good there** has nothing to put the rule on. Made again by a later change, it has the rule that change says (`1077`).
- **Media** has its settings in `settings/media-access.jsonl`, which goes along whatever becomes of the item: tried with an item binned before the publish and not. Library items have no such rule.

**Tests:** `tests/change-who-may-see.test.ts`, `tests/linked-workspaces.test.ts`, and the kept sequence “made for members and binned in a workspace, and binned in Main before it (1375)”.
