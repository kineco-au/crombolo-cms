# 618 — What 1.0 promises

**Epic:** B — Packaging and upgrades · **Priority:** must · **Size:** M · **Release:** 1.0
**Depends on:** —

## Story

As someone choosing a CMS, I want to read what stays the same for the whole of 1.x, and for how long
it is looked after, so that I can build a site on it without fearing each upgrade.

## Context

Read 2026-12-16:

- **`docs/api.md` has "The promise, before 1.0"** and nothing for after. It lets a minor remove an
  export once it has been deprecated for one minor.
- **Migrations have their rule already.** From 1.0 only `x.0.0` may remove anything from the
  database, and the plan's lint refuses anything else (`mayShipContract`,
  [`packaging-and-upgrades.md`](../../packaging-and-upgrades.md)).
- **Nothing is promised of the rest:** the Management and Delivery APIs, the remote protocol, files
  a site is made of, bundles and changes, settings, the command line's output and exit codes, and
  what an extension is given.
- **Names are held, not signatures.** `tests/api-surface.test.ts` fails on a name added or removed,
  and cannot see a type change.
- **Three connectors are new or have one real service behind them:** commerce (Shopify), and
  analytics (`602`) and translation (`600`), both still to be built.

## Decisions to make before starting

1. **How long 1.x is looked after,** for faults and for security, and whether only its newest minor
   is. Promise only what one maintainer can keep.
2. **Whether the new connectors are part of it.** Recommended: commerce, analytics and translation
   connectors are marked "may change in a minor" until a second real service has been built on each.
   A site that only uses `@crombolo/shopify` is not affected.
   The translation connector is held to it from 1.0 (decided with `600`, 2026-12-18).
3. **How a name is dropped.** Recommended: deprecated in a minor, removed only in the next major.
4. **The Management API.** It follows Umbraco's contract, which moves with the client. Recommended:
   promise the Delivery API and the remote protocol, and say the Management API may change when the
   back office moves to a new Umbraco.

## Plan

1. **One page, `docs/compatibility.md`:** each thing a site or tool relies on, whether 1.x keeps it,
   and how it would change. `docs/api.md` and `docs/packaging-and-upgrades.md` point at it.
2. **A level on each export** in `docs/api/surface.json`, stable or may change. A name marked "may
   change" says so where it is exported.
3. **Versions looked after,** by release and date, where `SECURITY.md` (story `621`) points.
4. **On the site** (story `617`), in plain words.

**No CLI command:** this is what is promised, not something to run.

## Acceptance criteria

- [ ] The page answers, for each of: the packages' exports, the Delivery API, the Management API, the
      remote protocol, site files, bundles and changes, settings, commands with their flags, JSON
      output and exit codes, extensions, and the database.
- [ ] It says how long 1.x gets fixes, and what a minor, a patch and a major may do.
- [ ] Every export in the snapshot has a level, and a test fails on one without.
- [ ] What is promised includes the error answers: a test checks every error the Delivery API and the
      remote protocol return against the shape they declare (the Management API's are story `084`, after
      1.0).
- [ ] `docs/api.md` no longer describes the time before 1.0 as the rule in force once 1.0 is out.
- [ ] The maintainer has read and agreed every line of it.
