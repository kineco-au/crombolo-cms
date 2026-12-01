# 476 — A replace takes its pages back out of the recycle bin

**Epic:** K — Moving content · **Priority:** should · **Size:** S
**Depends on:** 105

## Story

As someone making a site a copy of a whole-site file, I want the replace to go through
when some of the file's pages are in this site's recycle bin, so that a site replaced once
can be replaced back with what it held before.

## Context

Asked for by a host on 2026-12-01, seen on 0.89.0, and tried there as a proposal (the
patch that came with this story).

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

## Decided

- **Reverting puts it back in the bin.** The run records a node it took out as `unrecycle`,
  the mirror of `recycle`; reverting rolls its values back and recycles it, and that revert
  records it as `recycle`, so reverting the revert takes it out again.
- **The switch is `replace`,** on `CheckOptions` (it was `exact` on `ImportOptions`).
  `TransferInput.replace` (`'replace' | 'replace-all'`) sets it in `transferOptions`, so the
  check and the import both read it.
- **The check before a replace says so.** `siteReplaceCheck` passes the mode, so these
  nodes are not blocking, and its summary counts them (`restoring`, by kind):
  `crombolo site import` prints "restores … from the recycle bin", and a site copy says the
  same.

## Acceptance criteria

- [x] A replace from a file that carries pages which are in this site's recycle bin goes
      through, and those pages are live as the file has them, published where it says so.
- [x] A carried page of another type under the same key is refused, as before, and the
      site is left as it was.
- [x] An import that is not a replace still refuses to bring a page back from the bin.
- [x] Reverting the run leaves the site as it was before it, the bin included.
- [x] Tests on both dialects.

## Built

- `packages/transfer/src/check.ts`: `CheckOptions.replace`; a trashed node of the same
  type is planned as one present, `NodePlan.restore`, with no finding. Another type under
  the key is still `local-trashed`.
- `packages/transfer/src/import.ts`: each `restore` node is taken out of the bin, parents
  first, to the parent the file gives it (or `--under`'s), before the values are written;
  recorded as `unrecycle`.
- `packages/data/src/repositories/transfer-runs.ts`: `TransferAction` gains `unrecycle`.
- `packages/transfer/src/revert.ts`: an `unrecycle` change is planned as `recycle`, warns
  of children added since as a created node does, has its values rolled back and goes back
  in the bin last; its published state is left to the bin.
- `packages/server/src/bundle-install.ts`: `replace` moved to `TransferInput`, and
  `transferOptions` sets `replace: true` from it. `site-replace.ts`: `ReplaceSummary.restoring`.
- `packages/cli`: `siteReplaceCheck` counts `restoring` from the plan; `site import` prints
  and returns it (`restoring` in its output fields); a site copy prints it.
- `tests/site-replace.test.ts`, "a replace takes back the pages its file carries that are in
  the recycle bin here": the check counts the page and is clean, the replace brings it back
  published, an ordinary import is still refused, the revert puts it back in the bin and
  brings back what the replace recycled, and reverting that takes it out again.
- Docs: `content-transfer.md` ("Replacing a site", and `local-trashed`), release notes.
- Full suites: SQLite 5579 pass; Postgres 5580 pass, 2 hook timeouts under load in
  `extension-versions` and `workspaces` that pass alone.

## The proposal's test

`tests/site-replace.test.ts`, "a replace takes back the pages its file carries that are in
the recycle bin here": a site is replaced with another's file, then with its own earlier
file, and its page comes back; the other's file without a replace is then refused with
`local-trashed`. The existing "a refusal part-way" test, which bins a page of another type,
passes unchanged.
