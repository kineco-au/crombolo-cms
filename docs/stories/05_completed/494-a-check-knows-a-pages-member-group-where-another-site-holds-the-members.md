# 494 — A check knows a page's member group where another site holds the members

**Epic:** K — Moving content · **Priority:** could · **Size:** S
**Depends on:** 444, 460, 461

## Story

As someone applying a site file or a change to a site whose members are held by another
site, I want the check to look for a rule's member groups where the members are, so that it
does not tell me nobody can see a page that its members can.

## Context

A site can have its members held by another site (`members.source`, story 444): its Members
section works on that site's members and groups, and it keeps none of its own. A page's
rule on who may see it names its groups by name (story 460), and travels in a site file and
in a change.

When a bundle carries a rule naming a group the site lacks, the check adds a finding,
`access-group-missing`, of kind `auto`, which holds nothing up:

> "Library" is protected for Subscribers, which there is no member group for here yet:
> nobody can see it until there is

The check reads the site's own member groups (`packages/transfer/src/check.ts`). On a site
with `members.source` there are none, by design, so every rule that names a group gets the
finding.

Tried on 0.92.0 with two sites, the second with `members.source` set to the first:

- The first site has the group Subscribers, with a member in it, and a page protected for
  Subscribers.
- The first site's site file is applied to the second with `content import`, replacing it.
- The import succeeds, and the page's rule on the second site names Subscribers.
- `GET member-group` on the second site lists Subscribers, with the first site's id for it.
- The check's findings hold the message above for each protected page.

The message is untrue there twice over: the group exists where this site's members are,
and people are in it. The same was seen on 0.89.0.

## What to build

- **Where the site's members are held by another site, the check asks that site for its
  groups,** as the Members section's group list does, and raises `access-group-missing`
  only for a group that site lacks too.
- **Where that site can't be reached,** the check says the groups could not be looked up
  (story 461's wording for a source that does not answer), names the pages whose rules name
  a group, and holds nothing up. It does not say nobody can see the page.
- **The message for a group that is truly missing** on a site with `members.source` says
  where to add it: on the site that holds the members.
- **The same lookup wherever else a missing group is said:** the `notes` of a staged change
  and of `check`, and the merge view (story 460). Not tried here: whether they say it on a
  site with `members.source`; they are worth a test each.

## Decided (2026-12-04)

- **The source not answering is one finding,** not one per page: kind `auto`, code
  `access-groups-unchecked`, naming the first five protected pages and "and N more", as
  `misplaced-pages` does (story 492). It links to no page.

## The design

Found while planning:

- **Only the bundle check asks the wrong place.** It reads this site's `node` rows of
  member groups. The merge view's notes (`groupNotes` in `workspaces.ts`) and a staged
  change's notes (`change-transfer.ts`) already go through `memberGroupsNamed`, which asks
  the source. What is off there is the wording, "a group this site does not have", and
  that they say nothing when the source does not answer.

The plan:

1. **The check is given the groups.** `CheckOptions` gains the member group names and
   where they are held, or that they could not be read. The check reads the site's own
   rows only when given neither, so every other caller behaves as today.
2. **`transferOptions` fills it in** (`bundle-install.ts`) from `membersSourceFor(config)`,
   so the server's check, an import and `content import` with no server running all get
   it. A `MembersSourceError` becomes "could not be read", not a failed check.
3. **`access-group-missing` on such a site** says the group is missing on the site that
   holds the members, by its address, and to add it there.
4. **`access-groups-unchecked`** when the source does not answer: one finding, with
   story 461's sentence for a source that isn't answering (`notAnswering`).
5. **The merge view and a staged change's notes** take the same two wordings.
6. **Tests:** each acceptance criterion in `tests/content-transfer` beside the existing
   `access-group-missing` tests, with a second site as the source as story 444's tests
   make one; one each for the merge view and a staged change.

No migration. Nothing changes in what is applied.

## Not in this story

- Checking that a named member (`memberUserNames`) exists.
- Any change to what is applied: the rule is taken as it is today.

## Acceptance criteria

- [x] On a site with `members.source`, a bundle whose rules name groups the source holds
      raises no `access-group-missing`.
- [x] A group the source lacks raises it, and the message names the site that holds the
      members.
- [x] With the source unreachable, the check completes with one `access-groups-unchecked`
      finding naming the pages, and nothing is held up.
- [x] The merge view and a staged change's notes say the same on such a site.
- [x] A site that holds its own members behaves as today.
- [x] `docs/content-transfer.md` and `docs/configuration.md` ("Members held by another
      site") say what the check does.

## What was built (2026-12-04)

- **The check is given the groups.** `CheckOptions.memberGroups` (`packages/transfer/src/check.ts`)
  is the other site's group names and its address, or that it did not answer. Without it
  the check reads the site's own groups, as before.
- **`memberGroupsElsewhere`** (`packages/server/src/bundle-install.ts`) fills it in from
  `membersSourceFor(config)`, inside `transferOptions`, so the server's check, an import
  and `content import` with no server running all get it. It asks each time; the minute's
  cache is the running server's own.
- **`access-group-missing`** on such a site names the site that holds the members and says
  to add the group there. On a site that holds its own members it says what it said.
- **`access-groups-unchecked`:** one finding of kind `auto`, on the bundle and not on a
  page, with story 461's sentence, the first five pages by name and how many more.
- **The merge view and a staged change's notes** take the same two wordings
  (`groupLackingAt`, `groupsNotLookedUp` in `members-remote.ts`). They are told where the
  members are held by `membersHeldAt`, beside the `memberGroups` they already had.
- **Tests:** `tests/members-elsewhere.test.ts`, "a check looks for a rule's groups where
  the members are" (the check on a site file; a site with its own members; the merge
  view), and one in `tests/change-transfer.test.ts` for a staged change.

## Not as planned

- **Away, the notes carry one entry and keep their shape.** A note has a page's key (and,
  in the merge view, a group), so the one entry is given the first such page's; its
  sentence names them all.
- **A refusal counts as not read.** The other site refusing this site's account (a 403)
  is said with its own sentence in the same finding, not only a site that is down.
- **Postgres was not run:** nothing in the data layer changed. The two test files and the
  full suite pass on SQLite.
