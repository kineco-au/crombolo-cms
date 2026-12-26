# Brand

The mark is a terracotta disc with three even layers, cream, gold and cream, cut
straight on the right: the pastry Crombolo is named after, and a *C*. The full
logo is the mark and the wordmark. At a browser tab's size three layers blur
together, so the tab icon has two, thicker.

They live in `packages/backoffice-host/plugin/branding/` as SVG:
`logo-header.svg` and `logo-surface.svg` are the full logo, each with a `-dark`
pair whose wordmark is cream, and `favicon.svg` is the tab icon. They are the one
source; `crombolo/branding` exports the same bytes, and `docs/brand/` holds PNG
renders of the full logo and the three-layer mark. The gold, `#f7b765`, is the
logo's own colour and not a token.
The palette is declared once, as the `--crombolo-*` tokens in
`theme.css`, and taken from the logo: the disc's terracotta is `orange-deep`, the
wordmark's cocoa is `cocoa`, and the lighter roles are tints of the same hue
chosen so text on them clears WCAG AA (`tests/brand-exports.test.ts`).

## Where each file is used

| File | Used for |
| --- | --- |
| `favicon.svg` | The two-layer mark: the back office tab icon, and `faviconSvg` in `crombolo/branding` |
| `logo-header.svg` | The back office header, and `logoSvg` in `crombolo/branding` |
| `logo-header-dark.svg` | The same with cream lettering: the header in the dark and under High contrast, the sign-in page, and `logoDarkSvg` |
| `logo-surface.svg` | The same logo where Umbraco shows its alternative logo |
| `icon-mark.js` | The mark in one colour, served in place of the Umbraco icon in the icon registry |
| `backdrop.svg` | The backdrop of the client's own sign-in and error screens, with the mark as a watermark |
| `sites/crombolo-demo/components/shared/logo.tsx` | The Crombolo demo's mark |
| `packages/server/src/holding-page-built-in.ts` | The full logo on the built-in holding page |
| `crombolo-logo.png`, in the starter's and the demo's `content/media` | The full logo as a picture: plain in the starter, on the hero's green in the demo |

The layers are strokes drawn round 0,0 on a disc of radius 100, and each file
places them on its own disc. The wordmark was traced from the master artwork, so
it is paths: no font is needed to draw it. Where the mark has one colour, in the
icon and the backdrop, a mask cuts every layer out of the disc.
`tests/branding.test.ts` holds every file to the same drawing, so a new mark has
to land in all of them at once. The PNGs are rendered from the SVGs by hand.

## The palette

| Token | Value | Role |
| --- | --- | --- |
| `--crombolo-terracotta` | `#ad4f2c` | The accent: buttons, links, the active tab and section, and the selected tree item's text |
| `--crombolo-terracotta-hover` | `#9b4526` | The accent's hover fill |
| `--crombolo-terracotta-tint` | `#fbeee7` | Behind the selected tree item and the Overview's labels |
| `--crombolo-orange` | `#da987c` | A light tint, behind dark text only: the sign-in backdrop |
| `--crombolo-orange-light` | `#e2ae98` | Hover fill, never text |
| `--crombolo-orange-deep` | `#cb6f48` | The logo's terracotta: focus ring and the disc |
| `--crombolo-orange-text` | `#974b2b` | The accent's darkest step |
| `--crombolo-cocoa` | `#54321f` | Ink: text, icons, the wordmark, the header's text |
| `--crombolo-cream` | `#fff7ea` | The page ground, behind the white sidebar and panels |

The logo's own terracotta can't carry text: white on it is 3.8:1. So the accent
is the same hue deepened until white on it clears AA, at 5.3:1. As text it is
5.0:1 on cream and 5.3:1 on white. The header is white with a hairline under it,
the current section marked in the accent. Crombolo's own cards (the Overview
and the Settings landing page) take a soft shadow, `--crombolo-card-shadow`;
Umbraco's stay flat (story 237). Every box's headline sits on a pale
brown band in cocoa, `--crombolo-card-header-background` and
`--crombolo-card-header-text`: the Settings cards (`crombolo-settings-card`),
and every `uui-box`, Umbraco's and Crombolo's, through `--uui-box-header-background`
and `--uui-box-header-color`, which a dependency patch adds to UUI's box
(docs/backoffice-hosting.md, "Dependency patches"). The Crombolo demo's stylesheet
(`sites/crombolo-demo/css/`) uses the same family.

The fork reads three of these where Umbraco hard-codes its own:
`--crombolo-header-line`, `--crombolo-header-current-text` and
`--crombolo-section-sidebar-background`.

### Dark

The back office's dark mode (story 049) is `plugin/branding/theme-dark.css`: the
vendored `dark.css` for every token, then the brand on top of it.

| Token | Value | Role |
| --- | --- | --- |
| `--crombolo-night` | `#1f1813` | The page ground |
| `--crombolo-night-surface` | `#2a211b` | Panels |
| `--crombolo-night-alt` | `#342922` | The alternate surface |
| `--crombolo-night-surface` (header) | `#2a211b` | The header, a panel like the cards, with a hairline |
| `--crombolo-ink` | `#f6ede4` | Text and icons |
| `--crombolo-ink-dimmed` | `#c9b5a5` | Secondary text |
| `--crombolo-orange` | `#da987c` | Accent fill, with dark text, and the focus ring |
| `--crombolo-terracotta-light` | `#e8a688` | Links, the active section and tab, and the selected tree item's text |
| `--crombolo-cocoa-deep` | `#25160e` | Text on the accent |
| `--crombolo-card-header-background` | `#3a2c23` | A box's and a Settings card's title band, cream on it |

Cream text clears 13:1 on the panels, and the accent's dark text clears 7.3:1.
`tests/theme.test.ts` checks every pair against WCAG AA. "Match my system"
(`theme-system.css`) is the dark palette behind `prefers-color-scheme: dark`.
High contrast stays Umbraco's own, but its header, which is dark, has the cream-lettered logo and marks the current section in white (story 847).

### The sign-in

The sign-in page (story 808) is a dark sky with concentric circles rising from the bottom edge and the
form a little above the middle, and the dialog shown when a session ends is a card of the same dark,
with no circles. The dialog's fields, buttons and two-factor step are the page's (`form.js`). Both are the same in the light, dark and system themes; High contrast and forced
colours have plain colours and no circles. They share `plugin/sign-in/sunrise.js`, whose tokens are in
`theme.css`.

The pages a command-line sign-in, an agent and a push are approved on (story 810) have the circles too,
with their words on a card of the same dark and the logo once, on the card. They share
`plugin/sign-in/approval-page.js`, which draws the circles, the card and the logo round what each says.

The circles are CSS and hidden from screen readers: `circles()` and `circlesStyles`, for any element
that fills a page. One rule places them at every size:

- the innermost rises 31% of the window's height, or its shorter side less 424px where that is more,
  and never over 53%;
- its radius is 135px, 14% of the width and 65% of that rise together;
- the others' radii are 1.233, 1.55 and 1.917 times it.

| Token | Value | Role |
| --- | --- | --- |
| `--crombolo-sunrise-sky` | `#28120a` | The page's ground, and the dialog's card |
| `--crombolo-sunrise-band-one` to `-band-four` | `#36190c`, `#46210f`, `#5c2c14`, `#7d3d1c` | The circles, lighter towards the innermost |
| `--crombolo-sunrise-ink` | `#fff3e2` | Text, links and the focus ring |
| `--crombolo-sunrise-field` | `#3a2216` | A field |
| `--crombolo-sunrise-line` | `#c39a80` | A field's edge, and an identity provider's button's |
| `--crombolo-sunrise-notice` | `#4b2a17` | Behind a notice |
| `--crombolo-sunrise-button` | `#f7b765` | The button, caramel |
| `--crombolo-sunrise-button-hover` | `#ffca85` | The button's hover fill |
| `--crombolo-sunrise-button-text` | `#2f150a` | Text on the button |
| `--crombolo-sunrise-refusal` | `#ffb4a8` | A refusal's words |
| `--crombolo-sunrise-refusal-line` | `#ff9d8f` | The edge of the field it is about |
| `--crombolo-sunrise-dimmed` | `#dcc0aa` | Secondary text on the approval pages' card |
| `--crombolo-sunrise-choice` | `#8a6450` | The edge of a choice not chosen, on that card; the chosen one's is the button's caramel |
| `--crombolo-sunrise-edge` | `#7d4a2c` | That card's edge, decoration only |

On the lightest band the text is 7.5:1, a refusal 4.8:1, a field's edge 3.2:1 and the button 4.7:1.
The focus ring is the ink and not `--crombolo-orange-deep`, which is 2.3:1 there. `tests/theme.test.ts`
checks each on every band. On the card, the sky's colour, secondary text is 10.3:1, a choice's edge
3.4:1 and the chosen one's 10.1:1.

## Keeping Umbraco's name out

Nothing a person sees in the backoffice names Umbraco. Three layers do this,
and each one has tests.

- **Rebranded when vendored.** `vendor:backoffice` replaces Umbraco's name in
  every dictionary, in every language, and in the text Umbraco's components
  hard-code (`rebrandModule`, `rebrandDictionary`). It leaves anything that code
  depends on: aliases (`Umb.X.Umbraco`, `Umbraco.RichText`), paths, package
  names, URLs, and `'Umbraco'` used alone as a value, which is the provider name
  the authorize endpoint knows. The fork of Umbraco's client changes the few
  places where that value is also shown on screen
  ([backoffice hosting](backoffice-hosting.md#the-fork-of-umbracos-client)).
- **Our own sign-in dialog.** When a session ends, the client opens
  `Umb.Modal.AppAuth` before any private manifest has loaded. The public
  `plugin/sign-in` package replaces it with `crombolo-sign-in-dialog`.
- **Public overrides.** The language overrides (`plugin/localizations`) are
  public, so the text before sign-in uses the same words as the rest.

`tests/vendor.test.ts` fails if any served dictionary or module still shows the
name. `tests/branding.test.ts` checks the plugin and the server. The browser test
`sign-in-dialog.browser.ts` reads every section and the timed-out dialog.

Some things still carry the name, because changing them would break things:

- Identifiers that come from Umbraco's data model: property editor aliases such
  as `Umbraco.RichText`, and media property aliases such as `umbracoFile`.
  Admins can see these in Settings, but the vendored editor depends on them.
