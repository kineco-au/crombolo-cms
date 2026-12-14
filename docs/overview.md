# Crombolo — Overview

A full CMS on Bun and TypeScript, edited in an Umbraco-like back office, with SQLite by
default and Postgres when a site needs it.

## What it is

Crombolo is a CMS a site runs on, not a framework to build one with. Out of the box it
has:

- **Editing:** pages, media and a Library of shared elements in an Umbraco-like back
  office, with block editors, rich text, pickers, versions and rollback, a recycle bin,
  scheduled publishing, and content in several languages.
- **People:** users and user groups with granular permissions, members who sign in on
  the site or through an identity provider, and protected pages.
- **Work in progress:** workspaces that carry changes to pages, types and code apart from
  what is live, approvals before a change is published, and forms with their entries
  and handlers.
- **Delivery:** pages rendered by Crombolo from TypeScript templates with islands, or
  served headless through the Delivery API to a Next.js site or a single-page app; search,
  SEO, redirects and image crops built in.
- **A site as code:** types, data types, templates and settings are TypeScript files in
  the site's repository, promoted from development to test to production as code is, with
  value migrations and an upgrade check that refuses until the data is ready.
- **Running it:** one `crombolo` command line that builds, moves and runs a site, here or
  on another one; media on disk, S3 or Azure; webhooks, an audit log, and background jobs,
  on the server or on a worker of their own.
- **Extending it:** extensions and bundles that name their publisher and ask for the
  permissions they use, and an opt-in shop backed by a commerce platform, Shopify first.

[`features.md`](features.md) lists it in full, [`architecture.md`](architecture.md) says
how it fits together, and [`roadmap.md`](roadmap.md) says where it is going.

## The back office

Editors work in a back office built from Umbraco's open-source client, so it looks and
behaves as Umbraco's does. Crombolo builds it from its own fork (story 235), serves it
whole, and answers the same Management API contract (508 of its 513 operations,
[`api-coverage.md`](api-coverage.md)). The screens Umbraco does not have, such as
workspaces, approvals, the Library and the shop, are Crombolo's own, in the same style.
The sign-in page is Crombolo's too ([`backoffice-hosting.md`](backoffice-hosting.md)).

It is Umbraco-like, not Umbraco: no Umbraco package, Razor view or .NET code runs here,
and an Umbraco database is not opened in place.

## Decisions

| Area | Decision |
| --- | --- |
| Runtime | Bun and TypeScript throughout. No .NET. |
| Back office | Built from Crombolo's fork of Umbraco's client, its changes kept as commits on Umbraco's; served at `<backOfficePath>/backoffice/*` and shipped as `@crombolo/backoffice-dist`. One back office major per Crombolo major. |
| Database | Umbraco's relational model and semantics in Crombolo's own snake_case schema (`content_version`, `property_data`). **SQLite and Postgres**, both run in CI, behind one dialect seam. Every save is a version. |
| Rendering | Bun-native TSX server rendering with an Umbraco-shaped model API (`model.value('alias')`, layouts, sections), islands for what runs in the browser, and the Delivery API for a headless front end ([`rendering.md`](rendering.md)). |
| Schema | **Code first, in TypeScript files** under `components/` and `schema/`: content types, data types, languages and settings. The database's schema tables are a cache synced at boot; the back office's type editor writes the files ([`schema-as-code.md`](schema-as-code.md)). |
| Search | Database-native full text, **SQLite FTS5 / Postgres `tsvector`**, behind Umbraco's searcher and indexer endpoints ([`search.md`](search.md)). |
| Members | Stored locally, and linked to external identity providers (OIDC and OAuth) as Umbraco links external logins. |
| Packaging | A site installs `@crombolo/crombolo`; the composition root is framework code ([`packaging-and-upgrades.md`](packaging-and-upgrades.md)). |
| Promotion and upgrades | Metadata moves from development to test to production as files; a site's value migrations run once per environment; a Crombolo release is the same process with one more source of change. A pre-upgrade check proves and prepares the data while the current version is live, and `upgrade` waits for a clean check. Values are append-only and tagged with the schema state that wrote them, so a rolling deploy never interrupts readers. Production never upgrades itself. |

What is built and what is not is tracked as stories in
[`stories/README.md`](stories/README.md).

## Not part of it

- Umbraco's package ecosystem, Razor and AngularJS-era extensions. Crombolo's own
  extensions are npm packages ([`extensions.md`](extensions.md),
  [`bundles.md`](bundles.md)).
- .NET machinery: ModelsBuilder, Examine and Lucene, ImageSharp.
- Umbraco Cloud and Deploy, and Umbraco's commercial add-ons. Crombolo has its own forms,
  workflows and content transfer; its shop is a connected platform's
  ([`commerce.md`](commerce.md)).
- SQL Server.
- Moving an existing Umbraco site: its database is not opened in place, and no importer is
  part of this repository.

## Glossary — Umbraco term → Crombolo package

| Umbraco | Crombolo |
| --- | --- |
| `Umbraco.Core` (domain, notifications) | `packages/core` |
| `Umbraco.Infrastructure` + `Persistence.Sqlite` | `packages/data` |
| Content and media services | `packages/content` |
| `Umbraco.Cms.Api.Management` | `packages/api-management` |
| `Umbraco.Cms.Api.Delivery` | `packages/api-delivery` |
| `Umbraco.Cms.Api.Common` (OpenIddict auth) | `packages/auth` |
| `Umbraco.Cms.StaticAssets` + back office shell views | `packages/backoffice-host` |
| `Umbraco.Web.Website` + `PublishedCache.HybridCache` | `packages/render` |
| Document types and data types, as code | `packages/schema` |
| Deploy (content transfer) | `packages/transfer` |
| `Umbraco.Web.UI` (host app), `Views/` | `packages/server`, `apps/site`; a site's `components/` |
| `App_Plugins/` | npm packages, and a site's own `bundles/` |
