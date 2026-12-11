# 563 — A bundle installs the values of the types it brings

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S
**Depends on:** 558

## Story

As a developer installing a whole site's bundle, its definitions and its pages together, I
want each page's values taken as its type in the bundle defines them, so that the install
succeeds instead of refusing a property the type has.

## Context

Seen on 0.98.0, `contentImport` (`@crombolo/crombolo/host`) of a site bundle
(`expects: 'site'`, `replaceFiles`, `resolveAll: 'take-bundle'`, `publish`) into an empty
SQLite site. Among its definitions:

- a page type `productPage` with three compositions (`pageComp`, `productComp`,
  `productContent`), and one property of its own, `isGiftCard` (`trueFalse`), in a group of
  its own (`groups: [{ name: 'Product', alias: 'product', properties: { isGiftCard } }]`);
- pages of `productPage` whose values are `categories`, `images`, `isGiftCard`,
  `longDescription`, `measurements`, `sku`: all but `isGiftCard` from the compositions.

The install throws `This document's type has no property "isGiftCard".`
(`UnknownPropertyError`, `inShared: false`) from `#appendValues`
(`repositories/documents.ts`), and nothing is installed. The composition properties before
it in the list are accepted; the type's own property is not. On 0.97.1 the same bundle
installed, and the value was presumably dropped without a word, which is what 558 set out to
stop.

It turned out not to be `productPage`. The failing pages were of `multiVariantProductPage`,
which has the same compositions and no `isGiftCard`: the bundle carried an empty `isGiftCard`
value on them, left from the type those pages had before in Umbraco, which keeps a page's
values after a type change and never shows them. The install's check already called such a
value `missing-property`, automatic, "not imported", but the install still passed it to the
save. Before 558 the save skipped it without a word; 558 made the save refuse it.

## Acceptance criteria

- [x] A bundle carrying a value for a property its page's type does not have installs, the
      value left out as its `missing-property` finding says, every other value kept.
- [x] A save outside an install still refuses an unknown property (558).
- [x] A test imports such a node and reads its values back, on both dialects.

## Implementation

- `applyBundle` (`packages/transfer/src/import.ts`), in pass two, keeps only the values whose
  property the page's type has (`DocumentRepository.propertyAliases`), before the values kept
  here are left out and the rest laid over.
- `tests/content-check.test.ts`: "a value for a property the type does not have is left out,
  and the rest imported".
- The `missing-property` row in `docs/content-transfer.md` says it covers a property the type
  never had as well as a retired one.
- Found with the bundle that showed it, built outside this repository; the test is built from
  its shape, not from it.
