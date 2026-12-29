# 1048 — What is named in several languages is compared by those names

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As a publisher, I want a change to go through where nobody changed the item on the other site, so that a deletion isn’t held up by a conflict that isn’t there.

## Context

Reported by people who host Crombolo, 2026-12-29, on 0.116.0 with two sites on Postgres. The cause was read in the code here too. Not yet reproduced here.

A Library item in two languages was made in a workspace, published, and arrived on the second site. Nobody touched it again. A later workspace binned it. Staged on the second site, that change was refused: *“Careers…” was changed here since, so it is not deleted.* Every retry says the same, and the whole change is held with it. The same steps between two SQLite sites went through.

**Cause,** in `packages/server/src/change-transfer.ts`:

- `stateOf` gives an item one name: that of no language, else of the first language read. `fieldsOf` sets it as `@name` beside the names in each language.
- The languages are read in no order (`#pageLanguages` in `documents.ts`), so which is first is up to the database, and two sites can differ. That they differed there is inferred from the refusal, which names the item in Italian.
- A deletion compares every field, `@name` too. An edit leaves `@name` out for media alone. `pageFields` in `linked-state.ts` leaves it out of everything.

Reading the languages in a fixed order isn’t enough: their ids can differ between sites.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] A change that deletes or bins a page, Library item or media item in several languages goes through where the other site has it unchanged, whichever language either database reads first.
- [x] One whose name was changed on the other site, in any language, is still refused, naming it.
- [x] An edit to a page or Library item in several languages meets no conflict or difference over the single name, as media’s doesn’t.
- [x] Every other place that compares two states by `fieldsOf` does the same: whether two are alike, whether a change left the content as it was, and what a whole site or edits since a time bring.
- [x] What is said of an item names it in the site’s default language where it has that, and not in whichever was read first.
- [x] The tests put the languages in both orders, so they don’t depend on the database.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

- **One rule in one place:** `fieldsOf` in `packages/server/src/change-transfer.ts` gives an item the field `@name` only where it has no name in a language. Everything that compares two states goes through it: the deletion, the edit, whether two are alike, whether a change left the content as it was, a whole site and edits since a time.
  The copies of the rule in `pageFields` (`linked-state.ts`) and in the edit of media are gone. Where the change names an item in languages, a single name from before it or from this site is left out as well.
- **A change from an older site** holds `name` and `names` alike, and is compared by `names`.
- **What an item is called:** `calledIn` calls each page of a change by its name in this site's default language, as the change arrives. The languages of an item and of its versions are read in one order, the default first.
- **The tests** swap the ids of the two languages on one site or the other, which made SQLite show the fault. The two-language item also goes through every two of write, rename, move, take down in one or in all, and bin.
