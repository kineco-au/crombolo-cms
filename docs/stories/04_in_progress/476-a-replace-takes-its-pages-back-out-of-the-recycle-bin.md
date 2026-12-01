# 476 — A replace takes its pages back out of the recycle bin

**Epic:** K — Moving content · **Priority:** should · **Size:** S
**Depends on:** 105

## Story

As someone making a site a copy of a whole-site file, I want the replace to go through
when some of the file's pages are in this site's recycle bin, so that a site replaced once
can be replaced back with what it held before.

## Context

Asked for by a host on 2026-12-01, seen on 0.89.0, and tried there as a proposal (the
patch that came with this story). Not built here yet.

A replace (story 105) recycles the content the file lacks. So after site B is replaced
with A's file, B's own pages are in B's recycle bin. Replacing B with B's own earlier file,
or with any file that carries those pages, is then refused: the check raises
`local-trashed` for every one of them ("is in the recycle bin here; importing over it
would revive it silently"), and the only answer it offers is to leave the page out.

The finding protects an ordinary import, where bringing a deleted page back unasked would
surprise an editor. A replace is not that: it says the file is what the site should be,
and already takes the file's side of every other difference. The way out today is to
restore or empty the recycle bin by hand first, which nothing tells the person to do: a
host showing only the count reports hundreds of findings for one cause.

## The design

- **A replace restores what its file carries.** Where the import is a replace
  (`exact`), a node in the recycle bin here that the file carries, of the same type, is
  not a finding. It is planned like any node that is here, and marked `restore`.
- **The import takes it out of the bin first,** parents before children, to the parent the
  file gives it, then writes it as it does any other node. A page whose parent's restore
  already brought it back stays where it is.
- **A page of another type under the same key is still refused,** as now: restoring it
  would leave a page of a type the replace is about to retire.
- **Any other import is unchanged:** `local-trashed` is still blocking without a replace.

## Open points for review

- **Revert.** A replace records what it recycled so `content revert` brings it back. The
  proposal does not record what it restored, so reverting the run puts the page's values
  back but leaves it out of the bin. It probably should be recorded and put back in.
- **`exact` moved** from `ImportOptions` to `CheckOptions`, since the check now reads it.
  A name that says "replace" might suit it better there.
- **The read-only check** (`siteReplaceCheck`, and a `contentCheck` given no replace) does
  not pass `exact`, so it still reports these pages as blocking. Saying beforehand that a
  replace would restore them would be more useful.

## Acceptance criteria

- [ ] A replace from a file that carries pages which are in this site's recycle bin goes
      through, and those pages are live as the file has them, published where it says so.
- [ ] A carried page of another type under the same key is refused, as before, and the
      site is left as it was.
- [ ] An import that is not a replace still refuses to bring a page back from the bin.
- [ ] Reverting the run leaves the site as it was before it, the bin included.
- [ ] Tests on both dialects.

## The proposal's test

`tests/site-replace.test.ts`, "a replace takes back the pages its file carries that are in
the recycle bin here": a site is replaced with another's file, then with its own earlier
file, and its page comes back; the other's file without a replace is then refused with
`local-trashed`. The existing "a refusal part-way" test, which bins a page of another type,
passes unchanged.
