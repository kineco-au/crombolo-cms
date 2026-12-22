# 757 — Someone who opened a preview link can leave the preview

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S
**Depends on:** 738

## Story

As someone sent a preview link, I want to see that I am in a preview and be able to leave it, so
that an enquiry or a purchase I mean is not quietly held back.

## Context

A used preview link (story `368`) shows drafts for 30 minutes. Since story `738` that browser is in
a preview on the whole site, as a back-office preview is, so that what a developer wrapped is
intercepted there. An editor has *Exit preview*. A link's holder has no sign-in and no button: the
page looks like the live site until a card says something was intercepted. The docs tell people to
open links in a private window.

## Decisions

Taken 2026-12-22:

1. **On every page while the link lasts:** a small label in the bottom-left corner, "Preview" and
   *Exit preview*, opposite the "Intercepted, not performed" card; on a phone, above the card.

Settled with the design, told to the maintainer:

2. **A link into a workspace** has it too, naming the workspace: "Preview of Spring".
3. **Leaving** goes to the same page on the live site, or its home page where it has none, and
   destroys the visit's temporary records.
4. **An editor previewing from the back office** keeps the bar they have and does not see it.

## Design

"Someone who opened a preview link can leave the preview" and "On a phone, from a link into a
workspace", on the board "Story 645: server actions in the back office"
(https://claude.ai/artifact/RpLqH6Hy5e7nebncCjUi3Q). Approved
2026-12-22.

## Acceptance criteria

- [x] A link's holder sees that the page is a preview, as designed, on every page while it lasts.
- [x] Leaving ends the preview at once: the live site, its forms and its checkout, and the visit's
      temporary records are destroyed.
- [x] It is not in the page for a visitor of the live site, and in no cache.
- [x] It works with no JavaScript.
- [x] No command: a preview is looked at in a browser.
- [ ] Tests on SQLite and Postgres, and a browser test. SQLite's are run; Postgres and the browser
      test, `tests/browser/preview-label.browser.ts`, are not, and run in CI.
- [x] `docs/rendering.md`, `docs/workspaces.md` and the release notes.

## Implementation

Built on `story-756`, 2026-12-22. No migration.

- **The label** (`packages/server/src/preview-label.ts`): markup, its own styles and a form, with no
  script. `asLinkHolder` in `server.ts` adds it as the answer leaves, for a request whose link's
  cookie still holds (`linkedPreview`), so no template draws it and nothing kept has it; the page
  is `private, no-store` with no ETag. It is in HTML pages alone: not a page in a frame, a file served in a
  sandbox, or a part of a page a script fetched.
- **With the card:** the label's element holds the card (`PREVIEW_LABEL_CLASS` in
  `packages/common/src/intercepted.ts`; `showIntercepted` puts an island's there), so on a phone,
  720px and narrower, the two are a column at the bottom whatever the card's height. The label's
  own parts start from `all: initial`, so the site's CSS does not reach them.
- **Leaving** (`leavePreview`, `POST /crombolo/preview/exit`): `isSameOrigin`, as the member forms
  check; 403 from another site, 405 for any other method. It ends the visit (`scratch.end`), clears
  the link's cookie and answers 303 to `livePageOf`: the page by its key at its live address, a
  route, a public file or a product as asked, else `/`. The address is a path of the site's
  or it is `/`. It is answered ahead of a closed site's gate and never in a workspace's scope.
- ***Exit preview* in the back office** ends a used link into a workspace too; it ended Main's only.

Taken by the build:

- A link into a workspace since merged or discarded answers every page as "Not Found": the label is
  there too, as "Preview", so that its holder can leave.
- A site with no page for "Not Found" answers it in plain text; to a link's holder it is a plain
  page, for the label to be on.
- A long workspace's name is cut short with an ellipsis, so the label never meets the card.
- Under a policy that allows no inline styles the label is unstyled, as the card is, and works.

- `localReturnUrl` (`packages/core/src/return-urls.ts`), which leaving and signing in both check an
  address with, read `/.//other.example` as a path of the site's. It is refused now.

Limits:

- On a closed site a link opens its one page (446), so the label is there and not on the sign-in
  page the others answer.
- Leaving ends the browser's whole visit, as *Exit preview* does: temporary records it made in
  another workspace go with it.

Tests: `tests/preview-label.test.ts`, on SQLite in the 95 files 756 counts, then 544 pass in the 21
files nearest the last change. The label was looked at in Chromium with JavaScript off by a
throwaway script, at 1280, 760 and 390 pixels, with no card, a short one and one at its full height,
on a page whose CSS styles every button, form and span, and *Exit preview* pressed.
