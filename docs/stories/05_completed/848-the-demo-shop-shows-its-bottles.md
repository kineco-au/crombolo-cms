# 848 — The demo shop shows its bottles

**Epic:** V — Commerce · **Priority:** must · **Size:** S · **Release:** 0.113.1
**Depends on:** 576

## Story

As someone trying Crombolo by following the README, I want the shop of the site I made to have pictures, so that it
doesn't look broken.

## Context

Found 2026-12-26 on a site made by the README's steps. Harbourstone sells from the sample shop until it is given a Shopify
store's settings, and the sample drew a coloured square with the product's name for every product. The site's own
photographs were named in its catalogue as files, to be sent to Shopify, and the sample shows only addresses.

The bottlings' pages already share four photographs between twelve whiskies. The shop does the same.

Each template's `shop.ts` gives the sample the pictures' addresses on the site, and leaves the catalogue as it is for
Shopify. Tried in a browser on the server-rendered template; the other two are checked by the addresses they are given.

## Acceptance criteria

- [x] On a site made from any of the three Harbourstone templates, with no settings, every product has a picture: a
      bottling the one on its page, the tasting set a bottle, the glass a drawing.
- [x] They show on the site, in the Next.js front end and in the single-page one.
- [x] A line in a cart has its product's picture.
- [x] A store is still sent the catalogue's four files.
- [x] No command: it adds no operation.
- [x] A test asks for every picture; release notes say how a site made before gets them.
