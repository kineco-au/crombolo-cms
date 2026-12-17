# 617 — The site about Crombolo goes live

**Epic:** O — Building a site · **Priority:** must · **Size:** M · **Release:** 1.0
**Depends on:** 614

## Story

As someone who has heard of Crombolo, I want to open its site at its own address, so that I can
see what it does and read the documentation without installing anything.

## Context

Story `614` made `sites/crombolo-demo` the one site about Crombolo, and the release's
`brochureware` job its way to the hosted platform. Nothing has been sent yet. Read 2026-12-16:

- **The job has never been switched on.** The repository has no Actions variables, and its only
  secret is `NPM_TOKEN`. The job runs when `BROCHUREWARE_PUBLISH` is `enabled`, so v0.101.1's
  release skipped it.
- **The bundle builds.** `bun run brochureware:publish --dry-run` packs 256 files, 4.2 MB, and says
  the five `CROMBOLO_PLATFORM_*` settings are missing.
- **There is no address.** `crombolo.dev`, which bundle signatures name
  (`packages/server/src/provenance.ts`, `signing-keys.ts`), does not resolve. `crombolo.com` has name
  servers but no address. Who holds either was not checked.
- **The platform must run the release first.** The bundle asks for `@crombolo/crombolo` at or above
  the release that built it, so a site on the platform still on an older one refuses it.
- **Invented people sign the blog.** Its posts are by five made-up people with made-up jobs. That
  is fine in a template. On the product's own site it presents staff who do not exist.
- **The contact form has no handler,** so a message waits in the back office's Inbox and nobody is
  told.
- **No page says what is kept** of what a visitor sends.

## Decisions to make before starting

1. **Where it runs.** Recommended: the hosted platform, as the job was written for, so our own
   site tries the path customers use. The alternative is the container image (story `087`) on a
   cloud of ours: fewer parts, but the job would be rewritten.
2. **Its address.** Either way, hold `crombolo.dev` before 1.0: signatures name it for good.
3. **Who signs the blog.** Recommended: "The Crombolo team" on the live site, with the invented
   people kept in the `demo/crombolo` template.
4. **Who reads the contact form,** and the address that is told.
5. **Whether production stays promoted by hand.** Recommended: yes, until a few releases have gone
   through preview without a fault.

## Plan

1. **The site on the platform:** an organisation, a site, and preview and production environments
   on the current release, with a `deploy` token for this site alone.
2. **The repository's settings:** the variables `CROMBOLO_PLATFORM_URL`,
   `CROMBOLO_PLATFORM_ORGANISATION`, `CROMBOLO_PLATFORM_SITE` and `CROMBOLO_PLATFORM_PREVIEW`, and the
   secret `CROMBOLO_PLATFORM_TOKEN`. `BROCHUREWARE_PUBLISH` is set last: once on, a failed publish
   fails the release.
3. **The first publish by hand,** to preview, from a laptop with the same settings. It is not signed
   outside GitHub Actions, so preview has to take an unsigned bundle for it, or it waits for a tag.
4. **What a bundle does not carry,** set on the platform: Spanish at `/es` (`domains.ts` stays
   behind), the address and its certificate, e-mail, and who may sign in.
5. **Anything already there** from the earlier product site is other records, so it is removed by
   hand (614).
6. **The copy:** the blog's author, a privacy page in both languages, and the contact form's
   handler. The maintainer reads the words before they go in.
7. **Promote,** point the address at production, then put the address in the repository's home page,
   the README and npm's `homepage`.
8. **Keep it current:** `docs/development.md`, "Publishing the site about Crombolo", says the order
   for a release (the platform's version, the publish, a look at preview, promote) and how to go
   back to the publish before.

**No CLI command:** the script and the platform's own commands do all of it.

## What it has to get right

- **The preview is not indexed** by search engines, and production is.
- **The repository wins** over an edit made in the site's back office, so nobody writes there what
  they expect to keep. Contact messages are not content, and a publish must leave them.
- **A failed publish leaves the site as it was.**

## Acceptance criteria

- [ ] The site answers at its address over HTTPS, in English and at `/es` in Spanish.
- [ ] A release publishes it to preview with nobody touching it, signed, and the run says so.
- [ ] Production is promoted from a preview somebody looked at.
- [ ] Every address the earlier product site had reaches its page on the live site (the 39 that
      `tests/crombolo-demo.test.ts` opens), checked against production once.
- [ ] No invented person is shown as staff or an author on the live site. A site made from
      `demo/crombolo` still has its people.
- [ ] A contact message reaches the person chosen, and is still there after the next publish.
- [ ] A privacy page, linked from the footer, says what is kept and for how long.
- [ ] `/sitemap.xml` and each page's canonical address name the live address. Preview asks not to
      be indexed.
- [ ] Somebody is told when the site stops answering.
- [ ] Going back to the publish before has been done once, on preview.
- [ ] `docs/development.md` has the steps, and the README and npm pages link to the site.

## Left out

- **Counting visits:** story `602`. The site is a good first one for it.
- **Anything in the platform's own repository.** What it lacks is reported there.
