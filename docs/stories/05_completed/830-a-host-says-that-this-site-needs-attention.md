# 830 — A host says that this site needs attention

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** S · **Release:** 0.113.0
**Depends on:** 545

## Story

As someone working in the back office, I want a warning from my host to read as something about this site that needs
attention, so that I don't take it for another place to go.

## Context

Asked for by people who host Crombolo. Read in the code at 0.112.0:

- **`liveSite.between`** answers a label and a link, which the switcher (`side-switcher.js`) draws as an underlined link
  between the two sites' names. Where it says that something is wrong, it reads as a third place to go, and does not say
  which site it is about.
- **The live site's half** shows its state and a count inside its name (`.state`, `.count`). This site's half has nothing
  like it.

## Decided

Planned 2026-12-25, and queued for 0.113.0 after `829`, which changes the same files.

- **A handler of its own:** `liveSite.attention`, beside `state` and `between`, answering a label and a link. Not a kind
  on what `between` answers, so that a host can show "3 waiting" and a warning together.
- **One badge:** the site's own `backoffice.liveSite` is asked first, then extensions in the order they were installed,
  and the first answer is shown.
- **The rules of `between`:** two seconds, text only, 60 characters, the same address rules. An answer whose link is
  refused shows no badge at all: a warning that cannot be acted on is not shown.
- **An extension built with an older toolkit** has no such handler, and carries on as before.

## Design

Approved by the maintainer 2026-12-25: the board *Switcher: this site needs attention*,
<https://claude.ai/artifact/ASk8rEZGHQKzPHjPugrYLw>, seven artboards.

- **The badge** is straight after this site's name, inside its half: the message alone, bold, in a pill, with no icon and
  no red. Dark text on pale amber in the light and dark themes and on the live side; outlined, black on white, in High
  contrast.
- **The outline of the current site** goes round the name and the badge together, so the warning reads as this site's.
- **On the live side** the badge stays with this site's name.
- **Two links:** the name opens this site, the badge the place given.
- **Nothing to say:** no badge and no gap, with or without the link between the sites.
- **A narrow window:** the message is cut with an ellipsis first, and the live site's name and state stay in view.

## Plan

1. **The server** (`live-site.ts`, `bundles.ts`, `extension-process.ts`) asks `attention` with the other two and cleans
   what it answers; `GET <plugin>/api/live-site` carries it.
2. **The extension toolkit** (`packages/extension/src/runner.ts`) passes it through.
3. **The switcher** (`side-switcher.js`, `sides.js`) draws it, with the colours as theme variables.
4. **Docs:** the supported API and `docs/extensions.md`, "The live site"; `bun run generate`; release notes.

Tests: an answer from the site's own code, from an extension, from both and from neither; a handler that is slow, throws
or answers something else; markup, a message too long and a refused link; `between` alone as before; read again at
`829`'s times. No unit tests of the colours; one browser test of the badge and its link, run in CI.

## Acceptance criteria

- [x] The design is approved, and the switcher is as drawn, in every theme and in High contrast. (Under High contrast
      the badge is as drawn; the header round it is as it was before this story, not the white one drawn.)
- [x] A host or an extension can say that this site needs attention, with a short message and a link.
- [x] It shows as a badge in this site's half of the switcher, straight after its name: the message alone, with no icon.
- [x] It stays with this site's name while the person is on the live side.
- [x] With nothing to say, nothing is shown and no space is kept.
- [x] The name opens this site as now, and the badge opens the place given, under the address rules of `between`.
- [x] A screen reader hears the site's name with the message, and is told politely as it appears, changes or goes.
      (Read from the page's roles and names; not tried with a screen reader.)
- [x] The message is text, never markup, and is cut at a set length. In a narrow window the live site's name stays in view.
- [x] It is asked for when `between` is, story `829`'s times included once that is built, with the same two seconds; a
      handler that fails says nothing.
- [x] `between` without it looks and works as before.
- [x] No command: it adds no operation.
- [x] It is in the supported API and `docs/extensions.md`, "The live site", with unit tests and release notes.

## Not in it

Counts on sections or tabs, and more than one badge at once.

## Implementation

- **Server:** `liveSite.attention` beside `state` and `between` (`LIVE_SITE_HANDLERS` in `live-site.ts`), asked by
  `liveSiteAnswersOf` with the other two under the same 2 seconds and cleaned by `liveSiteLink`, as `between` is: text
  only, 60 characters, the same address rules. `firstAnswers` takes the first attention, the site's own
  `backoffice.liveSite` first and then extensions in install order; `liveSiteStatus` carries it in
  `GET`/`POST <plugin>/api/live-site`, beside a `state` answer too. `liveSiteProblems` and the site's own config check
  accept it; `extension-process.ts` makes a handler for it where the extension's description lists it.
- **Toolkit:** `runner.ts` lists and calls `attention`. An extension built with an earlier toolkit lists only `state`
  and `between`, so no `attention` handler is made for it.
- **A refused link** makes that answer no answer, as for `between`: the next answer in order, if any, is shown.
- **Switcher:** `attentionBadge` (`sides.js`) gives the label, the resolved link (`linkTarget`, as `between`) and what a
  screen reader hears, `<site name>: <message>`. With a badge, this site's half is a `role="group"` named that, holding
  the name link and the badge link; the current outline is on the group. A visually hidden `role="status"`
  (`aria-relevant="additions removals text"`) holds the same words, empty with no badge. Without a badge the markup is
  as before. The badge follows `liveSiteState`, so it appears, changes and goes at 829's times with no reload.
- **Colours:** `--crombolo-side-attention`, `-text` and `-line` in `branding/theme.css` and `theme-dark.css`; under High
  contrast (Umbraco's own stylesheet, which sets none of Crombolo's tokens) they are set in `theme.css` by
  `:root:has(link[href$="/high-contrast.css"])`.
- **Narrow window:** the switcher keeps `flex: none` (letting it shrink let the sections squeeze it at full width), and
  the badge's width is capped at `clamp(4em, 100vw - 610px, 30em)`, so it is cut with an ellipsis first: 150px at a
  760px window, as drawn. It carries its message as a `title` too, for a mouse.
- **Tests:** server answers from the site's own code, an extension, both and neither; slow, throwing, refused and
  markup answers; the extension process; the badge's words and links; appear, change and go through `readAgain`. A
  browser test in `members-elsewhere.browser.ts` (the content site in `serve.ts` now answers `attention`): not run,
  CI runs it.
- **Seen on a running site** (light, dark, High contrast, 760–1180px windows, both sides): as drawn, except that under
  High contrast the header is Umbraco's dark one and the current outline stays terracotta, as before this story,
  where the board draws a white header and a black outline.
- **Not seen:** a real screen reader. The group's name and the status region's words were read from the page. Whether a reader says the badge going depends on its support for removals.
