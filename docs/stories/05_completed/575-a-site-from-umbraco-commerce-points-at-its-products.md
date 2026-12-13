# 575 — A site from Umbraco Commerce points at its products

**Epic:** V — Commerce · **Priority:** could · **Size:** M
**Depends on:** 566

## Story

As a developer moving a store off Umbraco Commerce, I want the product pages the importer brought to point at the same products in the new shop, so that I don't pick each one again by hand.

## Context

From the proposal [`commerce-shopify.md`](../../proposals/commerce-shopify.md).

The importer brings a store's product pages as pages. It does not make the shop's
catalogue, which is the platform's own import, and it moves no orders or customers. Once
the products are in the shop, the pages are matched to them by the SKU they hold.

## Decisions

Settled 2026-12-14:

- **A SKU is found by a connector call:** an optional `bySkus(skus, call)` answers, for
  each SKU, the products holding a variant with it, so a SKU on two products is reported
  rather than guessed. Shopify (569) answers from the Admin API's variant search, about 50
  SKUs a call, so drafts and products not on the storefront are found too; the sample
  implements it. With a connector that lacks it, the command refuses, saying the shop
  cannot be matched by SKU.
- **A page already holding a product is left as it is,** and listed, "kept, differs", when
  its SKU now names another. `--replace` changes those that differ. Run again, only pages
  holding nothing change.
- **On a site requiring a workspace, each run opens one of its own,** "Products matched
  <date>", owned by the person running it, so the matches are looked at and merged, or
  discarded, as one change. `--workspace <name>` writes into an existing one instead. A
  site that requires none is changed in Shared, as other commands change it.

## Plan

- **The connector:** `bySkus?(skus, call): Promise<Map<string, CommerceItem[]>>`, bounded
  as every call; the conformance suite checks it when present (a known SKU, an unknown one,
  order kept). The sample answers from its variants.
- **`crombolo commerce match --by sku --property <alias> --into <alias> [--type <alias>]
  [--replace] [--workspace <name>] [--dry-run]`** (`packages/cli/src/commands/commerce/
  match.ts`): every page in Shared, published or not, whose type has both properties; the
  SKU property read as text, several SKUs separated by commas or lines, each matched and
  the products kept once, in order; `--into` must be a product picker, refused in words
  otherwise. Writes through the CLI's page operations (story 253), so validation, the
  audit and approval rules hold; a matched page is saved, not published.
- **The report:** matched (page, SKUs, product), already set, kept but differs, no SKU,
  not found, and a SKU on more than one product, with the counts; `-o json` gives the
  same. `--dry-run` reports and writes nothing, and opens no workspace.
- **The workspace:** opened only when something will change, through the operations
  `crombolo workspace open` uses; its name in the report.
- **Docs:** `docs/commerce.md`, "Coming from Umbraco Commerce"; the CLI reference
  regenerated (`cli:spec`, the docs seeds).
- **Tests:** `tests/commerce-match.test.ts` on both dialects, against the sample: a match,
  several SKUs, a SKU on two products, not found, a page already set kept and replaced
  with `--replace`, a second run changing nothing, `--dry-run`, the named workspace and
  `--workspace`, a connector without `bySkus` refused, `--into` naming the wrong kind.

## Acceptance criteria

- [x] `crombolo commerce match --by sku --property <alias> --into <alias>` sets each page's product reference from the SKU in the property named.
- [x] It reports what it matched, each page it could not match, and each SKU found on more than one product, and changes nothing with `--dry-run`.
- [x] On a site requiring a workspace it opens one of its own, or writes into the one named, to be looked at and merged.
- [x] Run again, it changes only what is new.
- [x] Tests cover matching, the report and the workspace against the fake connector; `docs/cli/commands.md` lists the command.

## Built

- **The connector:** optional `bySkus(skus, call)` answering a `Map` of each SKU to the
  products holding it. The sample answers from its variants; Shopify from the Admin API's
  `productVariants` (`sku:"…" OR …`, 50 a call, drafts included). Conformance checks it
  given `sku` (`HOUSE-250` for the sample, `LS-S` in Shopify's recordings, re-recorded).
- **`crombolo commerce match`** (`packages/cli/src/commands/commerce/match.ts`, the logic
  in `support/commerce-match.ts`): page types holding both properties (`--type` for one),
  `--into` refused in words unless a product picker; pages in Shared from
  `CommerceReferenceRepository.pagesOfTypes`; the SKUs asked fifty a call, each call bounded
  as every call is. Outcomes: matched, replaced, already set, kept (differs), no SKU, not
  found, with the SKUs no product holds and those on more than one. `-o json` answers the
  rows. Saved as drafts through the CLI's page operations.
- **Workspaces:** `siteDocumentOperations` takes a `workspace`. On a site requiring one, a
  run that changes something opens "Products matched <date>", owned by the person signed
  in (or the administrator); `--workspace <name>` writes into an open one by name.
- **Changes from the plan:** the command's tests start the command line on a SQLite site,
  as `commerce connect`'s do; the queries it uses are also run on Postgres by
  `tests/commerce-health.test.ts`. Its key query is reviewed in
  `tests/keys-per-workspace.test.ts`.
- **Tests:** `tests/commerce-match.test.ts`; the conformance count; `docs/cli` regenerated.

