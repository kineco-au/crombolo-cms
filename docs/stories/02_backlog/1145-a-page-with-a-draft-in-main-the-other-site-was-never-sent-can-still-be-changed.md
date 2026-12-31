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

## Plan

**What is so today.** The two seeds were found on the code of 2026-12-30. The steps a seed gives change with `1124`, so the steps written above are what is tried, not the seeds. Both sequences begin from a draft in Main that was never sent, which is no longer possible on a site of 0.118.0.

1. **Try them again,** after `1123` and `1124`, as kept sequences with the second site, *carried* set:
   - `published: change`, `one workspace: copy`, `published: unpublish`, `one workspace: move`, then its publish.
   - the same start, `one workspace: bin`, its publish, then `one workspace: change` in a new workspace, taken while open.
   Write here what each gives. Keep both sequences whatever the answer.
2. **From 0.117.0:** a change made there over a draft, exported by that release's own command and taken here. Use the two releases of the `beside` jobs (`scripts/release-beside.ts`). A change names those it needs in `depends`, checked in `change-transfer.ts`. Where the one named was only a draft and never sent, the change is to be taken, with its fields compared by value.
3. **Mend** only what one of these shows, a test first.

**Tests:** the two sequences, on both databases; the trial from 0.117.0 beside the others of the `beside` jobs.

**What may break.** Nothing if nothing is changed. If the dependency is let past, only for a change this site has no part of: one it could have and lacks is still asked for.

**Order and size.** S. Last of the set. If all of it passes it closes with the two sequences and no other change.

**Six more of this kind, found 2026-12-30** by five minutes of random sequences on SQLite with all of 0.117.0 merged (from seed 995634721): a draft in Main that was never sent, then the same page changed or taken down in a workspace. Seeds 995635327, 995635956, 995636372, 995636335, 995636559 and 995638648. Each is to pass here, or be shown to be another fault and given a story.

**One more, found 2026-12-31** by four minutes of random sequences on the code of `1159`: seed 652160050, pages, taken while open: `Main: change Below`, `one workspace: change Below`, `Main: unpublish Below`. The other site has a conflict. It passes here, or is given a story.

**Seven more, found 2026-12-31** from twenty minutes of random sequences on each database, on the code of `1098`. The code before `1098` does the same. Each is kept as a sequence on the waiting list, and begins with a draft in Main that was never sent, or has one saved over what a workspace changed.
On SQLite, seeds 341257279, 341265818, 341267584, 341274053 and 341274499; on Postgres, between the two databases, 212516689 and 212517452. Each passes here, or is given a story.
Seed 341274499 fails in two ways. With the page renamed as well, the other site asks for no earlier change and has a conflict over the title alone. Both are kept.

## Acceptance criteria

- [ ] Once `1123` is in, each seed's steps are tried again as they can then be made, in a workspace, and this doc says what they give.
- [ ] What still fails is mended, a test first; what can't happen any more is said, and its seed taken off the waiting list.
- [ ] A site on 0.117.0 that sends such a change to one on 0.118.0 is tried too, and what it answers is said.
- [ ] No new `crombolo` command, and no operation added.
- [ ] Release notes, if anything changed.
