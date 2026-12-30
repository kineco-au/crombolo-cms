# 1077 — Who may see a page goes with it to the other site

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** 1049

## Story

As somebody with pages for members, I want them to be for members on every copy of the site, so that nobody reads them without signing in.

## Context

Found by the second site of `1049`, 2026-12-30, by random runs, and reproduced by the sequences kept for it on SQLite and Postgres.

- **A members-only page copied** is open to anyone on the other site.
- **Made for members and put in the bin by one change:** the rule is lost there, so the page is open to anyone once it is taken out.
- **Made for members, and the page they sign in on deleted by the same change:** *could not be staged here*, with no reason a person could act on.

`tests/support/operation-second-waiting.ts` holds each fault with its fewest steps, under this story's number. The code is `packages/server/src/change-transfer.ts` unless said otherwise. Where the cause is given it was read in the code, not proven.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] A copy of a page for members is for the same members on the other site, in one change and in a workspace taken while open.
- [x] A rule set by a change that also bins the page is there when the page is taken out of the bin.
- [x] Where the rule can't be put there, the page is not made public: it is refused, naming the page and why.
- [x] The release notes carry it under `### Security`, with how to find a page already carried without its rule, if one can be found.
- [x] Each sequence kept for these passes and is off the list, and stays as a test.
- [x] The rules of what may differ (`tests/support/whole-site.ts`) are not loosened to get there; one that is wrong is put right here, with why.
- [x] No operation is added; the pairs and sequences of 938 already carry these to a second site.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## What the tests showed

`tests/change-who-may-see.test.ts`, on SQLite, before the fix: nine of its ten tests failed, and the kept sequences with them. The copy had no rule on the other site, a page binned with its rule came out of the bin
with none, and a missing sign-in page was no refusal. *Could not be staged here* came from reading the edited page in the workspace, where it was gone with what it was in: the change went out with an update without an `after`.

## Implementation

- **A copy** is given its rule as it is made (1010), and no change records it. `rulesFrom` adds it as the change is sent: as it is now, or as the first change since that set it found it. So a change made before the upgrade says it too.
  It does the same for a page taken out of the bin, which may have to be made again there. A page still there keeps the rule it has.
- **A page the change also takes away** goes in a new list, `rules`, with who might see it before and after. `stageRule` puts it on the page in the workspace, so that it goes to the bin with it. One changed on the other site since is a conflict.
- **A list, not a field of the page,** as a page binned with what it is in is not named in the change at all.
- **Refused as before** where the sign-in or no-access page is neither there nor coming, now for these too. A member group that is missing is still a note: nobody is in it, so nobody sees the page.
- **An older change or file** has neither, and is taken as it was: a test takes one without them.
- **Deleted for good, in a workspace already published:** the change has only the page as Main had it (1011), so its rule isn't sent. In the other site's bin the page is for whoever could see it there.
- **Pages already open** can't be listed from one site alone, as nothing there says the rule is missing. The release note says how to compare the two.
- **A copy made in a workspace taken while open** arrives with its rule. That it also arrives live is `1083`.

## After a review

Tests in `tests/change-who-may-see.test.ts`, committed failing, showed four more faults, on SQLite; each is fixed.

- **A page deleted for good on the other site** was made again there without its rule, by an ordinary edit or by an open workspace. Each page a change leaves standing now says it, as `rule`, which changes nothing where the page is there.
- **One that doesn't say isn't made,** and is named. This replaces what is said above of an older change: a page it only edits is taken as it was; one it would have to make is refused. The site it comes from is upgraded first.
  New ordinary pages from an older release are refused too: decided by the maintainer, 2026-12-30. The other choices were to take them with a warning, or silently.
- **A rule in `rules` is taken only with its page's deletion.** Where that was a conflict, or the change deletes no such page, the rule there stays. The stage and its preview list each, in `rules` and `notes`.
- **Edits since a time** gave a page copied and then changed the rule it was copied with. They give the one it has.
- **A page the person may not open** was named in a conflict or a note. It is *A page you may not open* now, unless the change itself names it.
