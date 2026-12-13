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

## Decisions

Settled 2026-12-13:

- **A reference stores `{ handle, id }`,** found by id in this store and, where the id is
  unknown here, by handle: content moves between a production store and a development
  store's staging site with nothing rewritten, and a product renamed in the shop keeps its
  id.
- **A collection's sort and page size are the data type's, and a page may change them:**
  the value is `{ handle, id, sort?, pageSize? }`, holding only what differs from the data
  type's defaults.

## Plan

- **The 565 interface grows what a picker shows:** `CommerceItem` gains `status`
  (`active`, `draft`, `unlisted`) and `price` (the lowest, for a product); a connector
  throttled by its platform throws `CommerceError` with `busy` and `retryAfterMs`, which
  the bound keeps. The conformance checks and `@crombolo/commerce-sample` follow (the
  sample gets a draft and an unlisted product, and a way to be busy).
- **Two data types,** wired wherever `Crombolo.FormPicker` is: the seeded data types and
  their storage (JSON in `Ntext`), the generated value type, `@crombolo/crombolo`'s
  editor value maps and `builtIn` helpers, the content files' reader (a handle, or a list
  of them, as shorthand), the value converter (the references, as stored: 567 resolves
  them) and the Delivery API's output.
  - `Crombolo.Commerce.Products`: config `min`, `max`, `collection?`; value
    `{ handle, id }[]`.
  - `Crombolo.Commerce.Collection`: config `sort`, `pageSize`; value
    `{ handle, id, sort?, pageSize? } | null`.
- **Offered only with a connector:** their back-office manifests are their own,
  `Crombolo.Commerce`, left out by the server when `commerce` is unset, as
  `Crombolo.AppPreview` is without an app address. A schema using them on a site with no
  connector is refused at sync, saying why.
- **The picker's API,** in the management API, for a signed-in user who may edit
  content: `GET …/commerce/search?q&kind&collection&after` and `POST …/commerce/items`,
  through the bounded connector. Busy is a 503 with `Retry-After`; another failure a
  problem naming the platform.
- **The picker,** `commerce-picker.js` and `commerce-collection-picker.js` in
  `backoffice-host/plugin`: search as the editor types (debounced), each row with image,
  title, price and status ("Draft", "Not on this storefront"); picked items reordered by
  drag and by keyboard; the minimum and maximum held; an item the platform no longer has
  shown as "Missing", and removable. Busy: "The shop is busy" and a retry, what was picked
  kept.
- **Validation:** the stored shape, a handle or an id in each, the minimum and maximum,
  `sort` and `pageSize` in range. A reference that does not resolve never refuses a publish
  (574 lists them).
- **Tests:** `tests/commerce-pickers.test.ts`, on both dialects: the data types with and
  without a connector, the API (search, items, busy, failure, permission), saving and
  versions, validation, a workspace's merge (both sides changing the list is a conflict),
  approval, a schedule, a bundle export and import, a change carrying the value, and a
  reference resolving against another store by handle. The pickers' logic in a plain
  module tested as `form-picker-options.js` is.
- `docs/commerce.md`, "Pickers"; the data types in `schema-as-code.md`.

## Acceptance criteria

- [x] Both data types are offered where a connector is named, and not otherwise; a type file uses them as it uses any data type.
- [x] The product picker searches by text, shows image, title, price and status, keeps the order the editor gives, and holds its minimum and maximum.
- [x] A draft, and a product not offered to the storefront, are marked in the picker; a product deleted since is shown as missing.
- [x] When the platform is busy the picker says so and tries again; it does not lose what was already picked.
- [x] A reference is saved, versioned, held in a workspace and merged, approved, scheduled, exported in a bundle and carried by a change as any value is.
- [x] A reference made against one store resolves against another holding the same handle.
- [x] Tests cover the stored value, validation, workspaces and transfer on both dialects; the picker's screen is covered where the back office's others are.

## Built

- **The interface grew:** `CommerceItem.status` (`active`, `draft`, `unlisted`) and
  `price`; `Product.status`; `search`'s `collection`; `CommerceError`'s `busy` and
  `retryAfterMs`, and `commerceBusy()` for a connector to throw. The conformance checks
  read the statuses and prices; the sample gained a draft and an unlisted product, offers
  neither in `find`, `collection` or `handles`, and takes a `busy` option.
- `packages/core/src/commerce-values.ts`: the editor aliases, `ProductReference` and
  `CollectionReference`, the readers (a handle, a list, or as stored) and
  `commerceValueMessages`, which `propertyMessages` calls, so a publish and the validate
  endpoint both hold the fewest, the most, a product twice, and a collection's order and
  page size. A reference that does not resolve is never a message.
- Stored as JSON (`JSON_VALUE_EDITORS`), typed in the generated types and in
  `@crombolo/crombolo/schema`'s editor maps, read from content files as handles, given to
  templates and the Delivery API as stored.
- **Offered only with a shop:** the pickers' manifest is `plugin/commerce`
  (`Crombolo.Commerce`), which the server omits when `commerce` is unset, as it omits
  Preview in app. **Not refused at sync,** as the plan said: schema sync knows no editor
  aliases (Crombolo's own Form Picker is not checked either), and refusing would stop a site
  booting the moment `commerce` is taken out. The boot logs the data types instead, and
  the editor shows nothing for them.
- `packages/server/src/commerce-api.ts`, mounted at `<backoffice>/crombolo/api/commerce`:
  `search` and `items` for a signed-in user with Pages; 503 with `Retry-After` when busy,
  502 naming the platform otherwise, 404 with no shop.
- `plugin/commerce/`: `products-picker.js`, `collection-picker.js`, `picker-parts.js`,
  `commerce-client.js`, and `picker-model.js`, the logic, tested without a browser.
  Reordering is by Move up and Move down, which the keyboard reaches; no dragging.
- `tests/commerce-pickers.test.ts`, 18 tests, on both dialects: offered with a shop only,
  the API (search, statuses, prices, a collection, items by id and by handle, busy,
  failing, signed out), saving, validation, a missing product publishing, a template and
  the Delivery API, versions and a rollback, a workspace's conflict and merge, a bundle to
  another site resolving by handle, the readers and the picker's model. **Approval and a
  schedule are not tested on their own:** they carry the value as every JSON value.

