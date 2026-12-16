# 610 — A front end built apart shows a customer's account

**Epic:** V — Commerce · **Priority:** should · **Size:** M
**Depends on:** 573, 576, 578

## Story

As the developer of a Next.js or single-page front end, I want to read the signed-in customer's
orders and addresses from Crombolo, so that my Account page needs no sign-in of its own with the
shop and never holds the shop's tokens.

## Context

- A template has this already: `site().commerce.customer()` reads the customer from the shop each
  time, with the shop's tokens kept sealed on the server (story 573), and `<Account>`, `<Orders>`
  and `<Addresses>` draw it. The Delivery API has the cart (576) and no customer.
- The Delivery API signs members in with the authorization code flow, through a member provider
  when `identity_provider` names one (`delivery-members.ts`), so through the shop too.
- **What is missing is the link between them.** The member's cookie names their sign-in with the
  shop (`commerce_customer_sign_in`), one row for each sign-in on one device. `authorize` reads
  that cookie, but the code, access and refresh tokens it leads to keep only the member's key, so
  a request with the token cannot say which sign-in is its own. A member may have several.
- **Two things read in the code, not tried:** the API's sign-out clears the cookie and ends the
  member's tokens, but does not end the shop's row. And the hourly sweep removes a row by when it
  was made, while an app's refresh tokens can go on being renewed past that.
- Moved from 578, which proves customer sign-in against Shopify in `demo/harbourstone`.

## Decisions

- **Through Crombolo, not straight to the shop** (2026-12-16): the app asks the Delivery API,
  which asks the shop. The shop's tokens stay on the server, and the answer has one shape
  whatever the shop. An app signing in with Shopify itself would hold its tokens, and work with
  Shopify only.
- **One read, not a way through to the shop** (2026-12-16): the request answers the signed-in
  customer's own account and takes no query or customer id.

## To decide before starting

- **A member not signed in through the shop:** a 404, or a 200 with no customer, so that an app
  can tell "no shop account" from "signed out" (a 401).
- **How long the shop's sign-in lasts for an app:** as long as its refresh tokens go on being
  renewed, or no longer than a member's session.

## Plan

- **The link:** the code, access and refresh tokens carry the shop sign-in's key from
  `authorize` on, in a column of their own (a migration). Null for every other sign-in.
- **`GET commerce/customer`** in the Delivery API, with the member's bearer token: name, e-mail,
  orders and addresses, as `customer()` answers in a template. `private, no-store`.
- **Sign-out** through the API ends the shop's row for that sign-in, and the sweep leaves a row a
  live token still names.
- **`@crombolo/delivery-client`:** `customer()`, with its types.
- **The demos:** an Account page and a sign-in and sign-out link in `harbourstone-next` and
  `harbourstone-spa`.
- **Docs:** `docs/delivery-api.md`, `docs/commerce.md` ("Customers" and "Privacy"), release notes.
- **No CLI command:** it answers only a signed-in customer about themselves, and an operator has
  no reason to read it.

## Acceptance criteria

- [ ] `GET commerce/customer` answers the signed-in customer's name, e-mail, orders and addresses,
      read from the shop at each request and kept nowhere.
- [ ] It answers only for the sign-in its token came from: two customers, and one customer signed
      in on two devices, each get their own.
- [ ] No token is a 401. A member who did not sign in through the shop is told so as decided
      above, and the shop not answering is a 503 in words for the visitor.
- [ ] Every answer is `private, no-store`, and the shop's tokens are in no answer, log or error.
- [ ] Signing out ends the shop's sign-in, and the app's token reads nothing after it.
- [ ] `@crombolo/delivery-client` has `customer()`, typed.
- [ ] A customer signs in through the store and sees their orders in `harbourstone-next` and
      `harbourstone-spa` (moved from 578), tried against the development store.
- [ ] The docs say how an app signs a customer in and reads their account, and what passes through
      Crombolo.
