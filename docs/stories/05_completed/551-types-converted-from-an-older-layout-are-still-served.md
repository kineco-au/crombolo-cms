# 551 — Types converted from an older layout are still served

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M
**Depends on:** 395, 520, 527, 529

## Story

As an editor on a site that came from before 0.94, where a host reports what the live
site holds, I want my page types still offered after the upgrade, so that moving to this
release does not take every type out of the Create menu.

## Context

Story 395: once a host reports a change as served, the site offers, outside a named
workspace, only what the served copy holds. A type is held back when the change that
**made** its file is neither reported nor older than the oldest one reported
(`served-schema.ts`, `build`: `made && !isServed(madeAt)`). Only files under `components/`
count.

Before 0.94 a type was `schema/content-types/<alias>.toml`. `crombolo upgrade definitions`
writes `components/content-types/<alias>.type.ts` (and moves its template beside it). The
site records those files, when it next starts, as one change of kind `outside`, "Changed
outside the back office". So, to the served view, the conversion **made** every type:

- the change is newer than everything the host reported before the upgrade;
- no host reports it, since it is not a change anyone applied to the live site: the live
  site ran its own conversion.

**What was seen (0.92 to 0.95.3, 2026-12-08).** A site with one page type, served on a
second site, both converted. Afterwards, on the working site:

- `GET document-type/allowed-at-root` answers only File and Folder, in Shared and in the
  person's own workspace (`crombolo-workspace: mine`), with and without
  `crombolo-purpose: content`. The type is in the types tree and reads by id, with
  `allowedAsRoot: true`. The live site, which reports nothing, offers it.
- A page of that type published in the person's own workspace raises its event with
  `needs` naming the conversion's change, which no host can ever apply.

The same holds for any type whose file reaches a site outside the back office (a deploy, a
site bundle's import): its `outside` or `bundle` change makes the file. There the host
knows when the live site has the same file, and can report that change by its key; `PUT
changes/served` takes any change the site holds. The conversion is different: the CMS
made the files itself, from definitions that were already served.

## Decided in planning (2026-12-08)

- **The served view follows a type by its key, not its path** (`served-schema.ts`): the
  versions of `schema/content-types/<alias>.toml` (listed by the site before 509) and of
  `components/content-types/<alias>.type.ts` with the same key are one history, and a
  template goes with its type.
- **A conversion is read from the history, nothing recorded differently:** a change that
  removes a type's `.toml` and writes its `.type.ts` with the same key converts it. Its
  versions count as served, since the live site runs its own conversion, and it never makes
  the type, so whether it is made comes from the old file's history. `needs` never names it.
- **So no migration:** a site already converted on 0.94 to 0.95.3, whose conversion was
  recorded as a plain `outside` change, is mended as it is. 529's workspace copies follow
  the same rule.
- Rejected: marking the change at the upgrade (sites already converted would need a
  migration guessing it the same way), and leaving it to the host to report the conversion
  (a type made after the last report and before the conversion would be served wrongly).


- [x] A type's file written by `upgrade definitions` continues the definition it was
      converted from: where that definition was served before the conversion, the type
      and its template are served after it, with nothing reported.
- [x] A type made after the last reported change and before the conversion is still held
      back after it, by the change that made it.
- [x] The same holds for a workspace's copies converted by story 529.
- [x] `needs` on a page's event does not name the conversion's change.
- [x] `docs/` says what a host reports for files that reach a site outside the back
      office: the `outside` or `bundle` change's key, once the live site holds the same
      files.
- [x] Unit tests cover a served type through a conversion, an unserved one through it, and
      the event's `needs`. Check and tests are clean.

## Built

- **The conversion is read more widely than planned.** Since 541 the upgrade drops the TOML
  paths from the site's file list without recording a change, so a site converted on 0.95.3
  or later has no TOML removal in its history. A conversion is the first change that writes
  a type's current `.type.ts` where the type was already in an older place: an older file
  with its key earlier in the history or in the same change, or in any file list the site
  kept since 0.92 (`ServedChangeRepository.listed`). Still read-side and by key.
- `served-schema.ts`: one history per type key across `components/` and
  `schema/content-types/` (and 0.93's folders); a conversion counts as served and never makes
  the type; a type moved between folders is changed, not made; older files recorded after the
  conversion (0.94 to 0.95.2 recorded the TOML removals again as workspaces opened) are
  ignored. A template goes with its type when the conversion removed its old file, matched
  by the type's alias. `FileVersion` gains `beforeHash`.
- 529's converted workspace copies need nothing more: a merge from one changes a type's file
  or makes one the workspace added, both judged as before. Not tested on its own.
- Tests: `tests/served-changes.test.ts` (a served type and template through a 0.94-style
  conversion, a later type still held back by its change, `needs` empty; a 0.95.3-style
  conversion found from the kept lists; a folder move).
