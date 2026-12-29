# 1029 — The pairs and sequences try big branches, more set-ups and slow work

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M
**Depends on:** 938, 939

## Story

As the maintainer, I want the operations tried where different code runs, so that a fault there is found by a test.

## Context

Asked for by the maintainer, 2026-12-29, after the stability release 0.117.0: most of its faults were found by reading the code or by people who host Crombolo, and not by a test. No release is set for it yet.

The pairs and sequences of `938` use single items on one server with files on disk. Suggestions 8 to 10 of the plan for 0.117.0.

- **Big branches:** above a certain size, work goes to a background job, which is other code.
- **More set-ups:** media kept in cloud storage, an extension that listens to events, content that is locked, and two servers on one database.
- **Slow work and clocks:** work that outlasts a sign-in, as the large benchmark’s did, and times set across a change of the clocks.
- **A second site:** `1043` carries every two operations done to one item in one workspace to a second site and compares the two. Not covered: changes made in Main without a workspace, two operations on different items, what isn’t a page, media or Library item, such as page types and the dictionary, and several changes carried one after another. Five faults of 0.117.0 (`1040`, `1041`, `1043`, `1044`, `1045`) were of this kind. The maintainer left the rest to this story, 2026-12-29.

## Acceptance criteria

- [ ] A branch big enough to go to a background job is in the trees the pairs and sequences use, for pages, media and the Library.
- [ ] Each set-up is one the sequences can be run on, on release builds, and `docs/testing.md` says how to run one alone.
- [ ] A publish, an import and an undo that outlast the sign-in that began them finish, or are refused before they begin.
- [ ] The operations that `1043` leaves out are carried to a second site and the two compared, one change at a time and several in a row.
- [ ] A time set before the clocks change is met once, at the hour it says.
- [ ] Each fault found is a story of its own.
- [ ] No `crombolo` command: it adds tests only.
