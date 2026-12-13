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

## Decisions before implementation

- **Whether a customer is a member.** Recommended: a customer becomes a member at first
  sign-in, as `oidc()` auto-links today, so members-only pages and segments work for them.
  Or kept apart, with no member record, and neither of those.

## Acceptance criteria

- [ ] `CommerceConnector` gains `customerSignIn`, the conformance suite checks it, and `@crombolo/commerce-sample` passes (565 left it to this story).

- [ ] A site names the shop's customer sign-in as a member provider in a line of config, and a customer signs in through the shop.
- [ ] Signed in, the visitor's cart is tied to the customer, and a cart begun signed out is kept.
- [ ] An account page lists the customer's orders and addresses from the platform; nothing of them is stored in Crombolo.
- [ ] Signing out of the site ends the session with the shop too, where the platform offers it.
- [ ] A page reading the customer is personal, and never cached.
- [ ] Tests cover sign-in against a fake provider, the cart's owner and the account page.
