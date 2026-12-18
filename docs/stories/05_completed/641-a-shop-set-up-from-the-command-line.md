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

- [x] A store is set up and checked without editing a file or opening the back office.
- [x] Connect Shopify uses them, and its test runs up to the store's own answer.

## Where it is

**Built (2026-12-18).** `crombolo commerce set` writes the four Shopify settings into `.env`, keeping
every other line; `--stdin` takes the token and the secret. It never prints a value, its errors
included, and refuses one `.env` would read back changed. `crombolo commerce show` names the shop,
whether it answers (exit 20 with the reason when not, as `status`) and its products.

- The connector gained an optional `store`, the store's address, so `show` can name it (kept, 2026-12-18).
- Shopify only: the help says another platform takes its own settings. Local only, as `.env` is.

Tests: `tests/commerce-set-show.test.ts`. The walkthrough's test runs `commerce set` and stops at
`commerce show`, which needs a real store.
