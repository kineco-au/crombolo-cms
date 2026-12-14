# 584 — A GraphQL API for reading content

**Epic:** F — Headless · **Priority:** could · **Size:** L
**Depends on:** —

## Story

As a front-end developer, I want to read a site's content with GraphQL, asking for the
fields I need across a page and what it links to in one request, so that my app is typed
from the site's schema and makes one call where REST makes several.

## Context

A gap against other systems, noted 2026-12-15 from general knowledge of them: Contentful,
Sanity, Strapi, Payload, Hygraph and Directus each offer GraphQL, and front-end developers
often expect it. Umbraco's own Delivery API is REST only.

**What we have.** The Delivery API (`docs/delivery-api.md`): content, media, search,
routes, the sitemap, forms, menus, the dictionary, settings and commerce, with expansion,
protection for members and preview. A site's types are TypeScript files, from which
`crombolo generate` already writes types for a front end.

**What it needs.**
- **A schema made from the site's types:** a GraphQL type for each page type, block type
  and media type, with its properties, compositions as interfaces, and pickers resolving
  to what they point at.
- **The same rules as the Delivery API:** published content only unless previewing,
  member protection, languages, start items, and its caching.
- **Limits:** a query's depth and cost bounded, so one request cannot read the site.

## Decisions

Open, to be asked one at a time before building:

1. **In core or an extension.** Part of `@crombolo/crombolo`, off unless switched on as the
   Delivery API is, or a first-party extension, which keeps a GraphQL library out of every
   site.
2. **Reads only,** or mutations for forms and the cart as well.
3. **The schema's shape:** our own, or one close to a common convention so existing
   front-end tools fit.

## Acceptance criteria

- [ ] With it switched on, one endpoint answers GraphQL queries for content by route, by
      key and by type, with filtering, sorting and paging as the Delivery API's query has.
- [ ] The schema follows the site's types: a property added to a type's file is in the
      schema after a sync, and the schema can be printed for a front end's code generation.
- [ ] A query reads a page, the blocks in it, the media it picks and the pages it links
      to, in one request.
- [ ] Nothing is answered that the Delivery API would refuse: drafts without preview,
      protected content without its member, a language the page is not published in.
- [ ] A query past the depth or cost limit is refused, saying which.
- [ ] Answers are cached and invalidated as the Delivery API's are.
- [ ] From the command line, here and with `--profile`: `crombolo graphql schema` prints
      the schema, for a front end's code generation and for CI to compare; `crombolo
      graphql query <file|->` runs a query as the person signed in, or published-only
      with `--public`; `status` says whether the endpoint is on.
- [ ] Each command is in the CLI reference (`bun run cli:spec`), and a test runs each one
      against a running site, its refusals and exit codes included.
- [ ] Unit tests on SQLite and Postgres; `docs/delivery-api.md` gains its section, and the
      Next.js demo shows one page read this way.
