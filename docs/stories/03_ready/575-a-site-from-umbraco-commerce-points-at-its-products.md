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

## Acceptance criteria

- [ ] `crombolo commerce match --by sku --property <alias> --into <alias>` sets each page's product reference from the SKU in the property named.
- [ ] It reports what it matched, each page it could not match, and each SKU found on more than one product, and changes nothing with `--dry-run`.
- [ ] On a site requiring a workspace it writes into one, to be looked at and merged.
- [ ] Run again, it changes only what is new.
- [ ] Tests cover matching, the report and the workspace against the fake connector; `docs/cli/commands.md` lists the command.
