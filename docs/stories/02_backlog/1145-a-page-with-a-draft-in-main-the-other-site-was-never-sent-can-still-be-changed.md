# 1145 — A page with a draft in Main that the other site was never sent can still be changed there

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 1121, 1123

## Story

As someone who carries changes to another site, I want a change to be taken there whatever drafts stood in Main as it was made, so that I'm not refused over work the other site never saw.

## Context

Found by the random sequences on the second site (`1049`), 2026-12-30, on SQLite, once `1075` to `1077` were built. Each begins with a draft saved in Main, which is never sent. Whether they came before those stories was not tried.

- **Seed 387725086:** change a page in Main; copy it in a workspace; unpublish it in Main; move it in the workspace. The other site refuses the workspace's change, as it needs the first one, which that site doesn't count as held.
- **Seed 387725220,** taken while open: change a page in Main; bin it in a workspace and publish; change it again in the workspace. The other site has a conflict over its name and title.

With Main read only (`1119`) there are no drafts in Main to begin from, so both may go with them.

## Acceptance criteria

- [ ] Once `1123` is in, each seed's steps are tried again as they can then be made, in a workspace, and this doc says what they give.
- [ ] What still fails is mended, a test first; what can't happen any more is said, and its seed taken off the waiting list.
- [ ] A site on 0.117.0 that sends such a change to one on 0.118.0 is tried too, and what it answers is said.
- [ ] No new `crombolo` command, and no operation added.
- [ ] Release notes, if anything changed.
