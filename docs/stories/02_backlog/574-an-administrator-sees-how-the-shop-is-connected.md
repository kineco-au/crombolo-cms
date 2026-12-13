# 574 — An administrator sees how the shop is connected

**Epic:** V — Commerce · **Priority:** should · **Size:** M
**Depends on:** 566, 568

## Story

As an administrator, I want one place that says whether the shop is answering and which pages point at products that are gone, so that I find a broken connection or a missing product before a visitor does.

## Context

From the proposal [`commerce-shopify.md`](../../proposals/commerce-shopify.md).

- **Settings, Commerce:** whether the store answers; the API version and when it stops being
  supported; the webhooks subscribed and when one last arrived; the last failure and how
  many calls failed in the hour; and a button to subscribe the webhooks again.
- **Pages holding a reference that does not resolve,** each linking to the page.
- **"Used on":** a product's pages, from the references, so an editor sees what removing a
  product touches.

## Acceptance criteria

- [ ] Settings, Commerce is offered where a connector is named, to those with the Settings section.
- [ ] It shows the connection, the version and its end of support, each webhook with its last arrival, and the hour's failures.
- [ ] It lists every page, in Shared, holding a product or collection that is gone, a draft or not offered.
- [ ] A product's "Used on" lists the pages referencing it, in the picker and by product in the screen.
- [ ] Its words name the shop, never an API, a token or a status code.
- [ ] Tests cover what the screen is answered with on both dialects.
