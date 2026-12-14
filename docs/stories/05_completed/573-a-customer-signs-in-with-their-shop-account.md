# 573 — A customer signs in with their shop account

**Epic:** V — Commerce · **Priority:** could · **Size:** L
**Depends on:** 569, 572

## Story

As a customer, I want to sign in to the site with my shop account and see my orders, so that I have one account, and my cart is mine wherever I sign in.

## Context

From the proposal [`commerce-shopify.md`](../../proposals/commerce-shopify.md).

Shopify's Customer Account API signs a customer in with OpenID Connect. The package gives
the site's member sign-in a provider for it, through the `oidc()` support of story 031.
A customer's orders and addresses are read from the platform for an account page; Crombolo
stores none of them.

## Decisions

- **A customer is a member.** The first sign-in creates one (or links one by verified e-mail
  where the site turns that on), as any OpenID Connect sign-in does, so members-only pages,
  groups and segments work for customers. The member holds a name and e-mail only. Chosen
  over a customer kept apart.
- **The shop's token lives on the sign-in.** It is kept on the server, sealed in the
  database with the site's secret key, refreshed when it runs out, and deleted at sign-out or when the
  sign-in ends; never sent to the browser, one for each device. Chosen over keeping it on
  the member, or not at all.

## Plan

- **The connector** (`packages/core/src/commerce.ts`), optional `customerSignIn`:
  - `provider()`: what `oidc()` needs (issuer, client id, scopes, flows), and how its
    sign-out is named.
  - `customer(token, call)`: name, e-mail, `orders` (a page: number, date, total, status,
    lines, the platform's address for it) and `addresses`.
  - `identifyCart(cartId, token, call)`: the cart made the customer's, its lines kept.
  - Conformance checks each, given a token from the test's issuer.
- **Configuration:** `members: { providers: [shopCustomers()] }`, one line, made from the
  configured connector's `provider()`. A connector without `customerSignIn` is refused at
  start, in words.
- **The token** (`packages/data`): a table `commerce_customer_sign_in` (key, member key,
  the access and refresh tokens, expiry, created). The member's ticket carries its key. A
  migration, its `release` the release it ships in, undone in every test rewind.
  - Each token is sealed with `sealSecret` (`packages/server/src/secrets.ts`: AES-256-GCM,
    `CROMBOLO_SECRET_KEY`), as webhook headers, two-factor secrets and providers' client
    secrets are, so a database dump alone reveals none. Chosen over sealing them into a
    cookie: the server can end one at sign-out or when the member's stamp changes.
  - A site without a usable secret key is refused customer sign-in at start, in words.
  - A token that no longer opens (the key changed) ends that sign-in's shop part, as a
    refused refresh does.
  - Refreshed before a call when it is within a minute of running out; a refusal ends that
    sign-in's shop part, and the page shows signed in but with no orders.
  - Deleted at sign-out, when the ticket's stamp changes, and by the expired-sessions job.
- **The cart:** at sign-in, a cart cookie already held is made the customer's with
  `identifyCart`, so a cart begun signed out is kept. Each cart call made for a signed-in
  customer carries their token.
- **Templates:** `site().commerce.customer()` answers the signed-in customer's details,
  orders and addresses, or null. Reading it makes the page personal. `crombolo commerce add`
  writes an Account page template with `<Orders>` and `<Addresses>`.
- **Sign-out:** the member sign-out's `signOutUrl` already sends the visitor to the
  provider's end-session address; the shop part's row is deleted first.
- **The sample:** `customerSignIn` against an issuer the tests start
  (`tests/support/fake-oidc.ts`), with two sample orders for any customer.
- **Shopify:** the Customer Account API: its OpenID Connect discovery for the shop,
  `customer { orders addresses }`, and `cartBuyerIdentityUpdate` with the customer's
  token. Recorded in the documented store, as the other operations are.
- **Docs:** `docs/commerce.md` (customers), `docs/operations.md`'s sign-in providers, release
  notes with the migration.
- **Tests:** sign-in against the fake issuer making a member; the token kept encrypted,
  refreshed and deleted at sign-out; a cart begun signed out kept; the account page
  personal, its orders and addresses from the shop and none stored; conformance for the
  sample and Shopify replayed. Both dialects, for the table.

## Acceptance criteria

- [x] `CommerceConnector` gains `customerSignIn`, the conformance suite checks it, and `@crombolo/commerce-sample` passes (565 left it to this story).
- [x] A site names the shop's customer sign-in as a member provider in a line of config, and a customer signs in through the shop.
- [x] Signed in, the visitor's cart is tied to the customer, and a cart begun signed out is kept.
- [x] An account page lists the customer's orders and addresses from the platform; nothing of them is stored in Crombolo.
- [x] Signing out of the site ends the session with the shop too, where the platform offers it.
- [x] A page reading the customer is personal, and never cached.
- [x] Tests cover sign-in against a fake provider, the cart's owner and the account page.

## Built

- **Core:** `CustomerSignIn` (`provider()`, `customer(token)`, `identifyCart(cartId, token)`) on
  the connector, bounded like every other call; `Customer`, `CustomerOrder`,
  `CustomerAddress`. The conformance suite checks it given `customer: { token }`.
- **Auth:** `OidcIdentity.tokens` and `OidcClient.refresh()`; `MemberTicket.shop` names the
  sign-in's row.
- **Migration 121** (`AddCommerceCustomerSignIns`): `commerce_customer_sign_in`, the access
  and refresh tokens sealed with `sealSecret`, by `CustomerSignInRepository`.
- **Server:** `shopCustomers()` (kind `shop`), resolved at start by `withShopProvider` and
  refused without a connector offering it or a usable secret key. `ShopCustomerSessions`
  (`packages/server/src/commerce-customers.ts`) begins, refreshes (within a minute of
  expiry), ends and hourly sweeps sign-ins; member auth begins one at sign-in through the
  shop, identifies the cart in the cookie, ends it at sign-out and when the stamp changes.
  `site().commerce.customer()` marks the page personal; a cart made while signed in is
  identified.
- **Shopify:** `customerAccount: { shopId, clientId, clientSecret? }`, the Customer Account
  API (`CromboloCustomer`, a 401 is no customer) and `cartBuyerIdentityUpdate`
  (`CromboloCartBuyerIdentity`), answered by the documented store and recorded; replays
  keep a refusal's status.
- **Sample:** `customers: { issuer, clientId }` reads who a token is for from its claims.
- **Kit:** `<Account>`, `<Orders>`, `<Addresses>`.
- **Tests:** `tests/commerce-customers.test.ts` (both dialects), against the fake issuer,
  which now issues JWT access tokens and refresh tokens and can refuse a refresh; the
  Shopify session's customer check.
- **Departures:** the Shopify recordings come from the documented store, not a real one,
  as 569's do. Signing out of the shop is the provider's end-session, as for any provider.
