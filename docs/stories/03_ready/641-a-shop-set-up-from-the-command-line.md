# 641 — A shop set up from the command line

**Epic:** V — Commerce · **Priority:** should · **Size:** S · **Release:** 1.0
**Depends on:** —

## Story

As a developer connecting a store, I want a command that writes its details and says whether it
answers, so that I do not edit `.env` by hand or open the back office to find out.

## Context

Found writing Connect Shopify (`613`): the reader adds four `SHOPIFY_*` lines to `.env` by hand. A
file block cannot do it, as it would replace `CROMBOLO_SECRET_KEY`. Only Settings › Commerce in the
back office shows which shop the site sells from and whether it answers.

## Plan

- `crombolo commerce set --store <name> --storefront-token <t> --client-id <id> --client-secret <s>`
  writes them to `.env`, keeping every other line, and `--stdin` reads the secrets.
- `crombolo commerce show`: the shop the site sells from, whether it answers, and its products'
  count; secrets never printed.
- Connect Shopify uses both.

## Tests

- `commerce set` writes the four settings and keeps the rest of `.env`; a second run replaces them.
- `commerce show` names the sample when none is set, and a store that does not answer, saying why.

## Acceptance criteria

- [ ] A store is set up and checked without editing a file or opening the back office.
- [ ] Connect Shopify uses them, and its test runs up to the store's own answer.
