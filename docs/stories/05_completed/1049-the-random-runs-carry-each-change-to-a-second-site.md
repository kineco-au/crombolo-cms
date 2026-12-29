# 1049 — The random runs carry each change to a second site

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** 938, 1043

## Story

As somebody who runs two copies of a site, I want what is tried on one site carried to another and the two compared, so that what differs is found by a test and not by me.

## Context

Asked for by the maintainer, 2026-12-29, once six faults of this kind had been reported by people who host Crombolo in a day (`1040`, `1041`, `1043`, `1044`, `1045`, `1048`). It takes back part of what was left to `1029` earlier the same day.

The pairs and sequences of `938` try operations on one site. `1043` carries every two operations done to one item in one workspace. Changes carried one after another, on different items, or made in Main are tried by nothing.

**The rule:** once everything is carried, both sites are the same, or Crombolo has named what is different.

## Plan

1. **A second site in the sequences.** It starts as a copy of the first. Each change of the first, a workspace’s publish or an edit in Main, is staged and published there in order, by the same requests a person’s site makes. At the end the two are compared: items, places, order, languages, what is live, drafts, rules, times, types, dictionary and the bin.
2. **One that isn’t a perfect copy:** on the other database where the run has both; with its languages, types and items under other ids, and read in another order; with things of its own in its bin.
3. **Nothing left out unsaid:** each item of a change is applied, refused or named in the answer. One that is none of these fails the test.

What is meant to differ is a list of rules, each with the story that decided it, such as `430` (a deletion for good arrives in the bin). It is not a list of faults.

Edits made on both sites, and a different release on each, stay with `1029`.

## Acceptance criteria

- [x] The sequences carry each change to a second site and compare the two at the end. A failure prints the seed and the fewest steps, and is kept as a test by name. — `tests/support/second-site.ts`; `operation-sequences-kept.ts` keeps each by name with `carried: true`.
- [x] The faults of `1040`, `1041`, `1043`, `1044`, `1045` and `1048` are each found by it, or by the test of `1043`, with their fix taken out. — The table below says what found each.
- [x] A run from SQLite to Postgres and one from Postgres to SQLite are among them, on release builds. — One seed in three each way on Postgres (`betweenOf`), and the `sequences` job of a release runs there.
- [x] Each rule of what may differ names its story, and a test shows it failing on a fault put there on purpose. — `tests/second-site.test.ts`.
- [x] How long it adds is measured and written in `938`. The ten minutes of a release are lengthened if fewer sequences are tried than before. — `938`, “How long it takes”; the job runs 20 minutes.
- [x] Each fault found is a story of its own in 0.117.0. — 32 faults, by cause, in `1075` to `1084`; the list names the story of each.
- [x] `docs/testing.md` says how a seed is run again with its second site. — “Operations one after another”.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes. — It adds tests only; `docs/testing.md` and the release notes say so.

## Implementation

- **The second site** (`tests/support/second-site.ts`) takes each change as a person's site does: `GET …/changes/{id}/bundle` from the first, `PUT …/changes?stage=true` to the
  second, then the publish of the workspace that opens. What Main records in no change is done by hand on both. A conflict, an item that isn't there or a server error is a fault.
- **The comparison** (`whole-site.ts`) reads both whole: items, places, order, languages, what is live, drafts, who may see a page, times, types, words, files and the bin. It goes
  by what each item is, as their ids differ.
- **It isn't a perfect copy.** Its languages have each other's ids, its types and items others, it reads them in another order, and it has a page and an item of its own in its bin
  that use what arrives. On Postgres one seed in three goes to SQLite and one comes from it.
- **A site with more in it** (`operation-mixed.ts`): two languages, items that use one another, words, times and types. One seed in four is on it.
- **Taken while open:** one seed in five sends each workspace before the first site publishes it. The fault of `1040` is only there.
- **What may differ** is four rules: a deletion for good arrives in the bin (`430`), what the first site still uses isn't deleted (`1043`), an edit not yet live is left as the
  answer says (`793`), and the version of the definitions is each site's own (`927`).

**What found each fault, with its fix taken out** (SQLite):

| Story | Found by |
|---|---|
| `1040` | The sequence kept for it, on pages, media and the Library, taken while open. Neither the test of `1043` nor a published change shows it |
| `1041` | Two sequences kept for it: a type deleted that only the second's bin has an item of, and media used there alone |
| `1043` | A page moved and taken down at once |
| `1044` | An edit in a language that is down |
| `1045` | Changed by a workspace while it is in Main's bin, for pages and media, and 12 of `1043`'s own |
| `1048` | Two sequences kept for it, and the random seeds of two minutes |

**What it found** is in `tests/support/operation-second-waiting.ts`: each fault with the sequences that show it, under the story that fixes it. A seed that meets one ends there, so
what lies behind them isn't seen until they are fixed.

**Not covered:** edits made on both sites, and another release on each (`1029`).
