# 566 — An editor picks products and collections

**Epic:** V — Commerce · **Priority:** should · **Size:** L
**Depends on:** 565

## Story

As an editor, I want to pick products, or a collection, from the shop into a page, so that a page shows what the shop sells without anyone typing a product's details in twice.

## Context

From the proposal [`commerce-shopify.md`](../../proposals/commerce-shopify.md).

Two data types, drawn by the back office's own code (`backoffice-host`) for whichever
connector the site names:

- **Product picker** (`Crombolo.Commerce.Products`): one or several, with a minimum and
  maximum, optionally limited to a collection. It searches as the editor types, and shows
  each product's image, title, price and status.
- **Collection picker** (`Crombolo.Commerce.Collection`): one collection, with a default
  sort and page size.

A page stores references only, never a title or a price. The picker searches the platform's
admin, which also holds drafts and products not offered to the storefront: each is marked,
may still be chosen, and is left out when the page renders (567). Page validation has no
warning level, so a publish is not refused for a product that is gone; 574 lists such pages.

## Decisions before implementation

- **What a reference stores.** Recommended: `{ handle, id }`, found by id in this store and,
  where the id is unknown here, by handle. A production store and a staging site's
  development store give one product different ids and the same handle, so content moves
  between environments with nothing rewritten; the risk is a handle meaning another product
  in a store whose catalogue was not copied. Or the id only, with a value per environment
  (`docs/environments.md`): exact, but every reference is set again in each environment.

## Acceptance criteria

- [ ] Both data types are offered where a connector is named, and not otherwise; a type file uses them as it uses any data type.
- [ ] The product picker searches by text, shows image, title, price and status, keeps the order the editor gives, and holds its minimum and maximum.
- [ ] A draft, and a product not offered to the storefront, are marked in the picker; a product deleted since is shown as missing.
- [ ] When the platform is busy the picker says so and tries again; it does not lose what was already picked.
- [ ] A reference is saved, versioned, held in a workspace and merged, approved, scheduled, exported in a bundle and carried by a change as any value is.
- [ ] A reference made against one store resolves against another holding the same handle.
- [ ] Tests cover the stored value, validation, workspaces and transfer on both dialects; the picker's screen is covered where the back office's others are.
