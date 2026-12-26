# 847 — The header reads well in High contrast

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** S · **Release:** 0.114.0
**Depends on:** —

## Story

As someone who uses the High contrast theme, I want to see the logo and which section I am in, so that the header works
for me as the rest of the screen does.

## Context

Under High contrast the header is Umbraco's dark navy with white text. The logo stays dark brown, and the current
section's outline terracotta, both hard to see on it. **Decided** (2026-12-26): the header stays navy; the logo is the
one with cream lettering (`logo-header-dark.svg`), and the outline white. Nothing new is drawn.

## Acceptance criteria

- [x] Under High contrast the header shows the cream-lettered logo and a white outline round the current section, on Main
      and on the live side, and both change with the theme without a reload.
- [x] Each clears 3:1 against the header, and text 4.5:1.
- [x] A site's own logo is left as the site gave it.
- [x] The other themes are unchanged.
- [x] No command: it is how a screen looks.
- [x] Release notes.

## Implementation

- **In the fork** (`docs/backoffice-hosting.md`): the header's logo follows the theme, asking for `logo-dark` under High contrast
  as it does on the live side.
- **In `theme.css`:** `--crombolo-header-current` and its text are white under High contrast, for the section's mark and the outline
  in the switcher between the two sides.
- **Measured against the header:** on Main's navy, lettering 13:1 and the outline and text 14.6:1; on the live side, whose header
  is teal in every theme, over 10:1, 11.9:1 and 7.7:1.
- **A site's own logo:** the back office has no setting for one. An extension that hides or sizes the logo with
  `--umb-header-logo-*` does so still.
