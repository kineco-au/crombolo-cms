# 847 — The header reads well in High contrast

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** S · **Release:** to be decided
**Depends on:** —

## Story

As someone who uses the High contrast theme, I want to see the logo and which section I am in, so that the header works
for me as the rest of the screen does.

## Context

Under High contrast the header is Umbraco's dark navy with white text. The logo stays dark brown, and the current
section's outline terracotta, both hard to see on it. **Decided** (2026-12-26): the header stays navy; the logo is the
one with cream lettering (`logo-header-dark.svg`), and the outline white. Nothing new is drawn.

## Acceptance criteria

- [ ] Under High contrast the header shows the cream-lettered logo and a white outline round the current section, on Main
      and on the live side, and both change with the theme without a reload.
- [ ] Each clears 3:1 against the header, and text 4.5:1.
- [ ] A site's own logo is left as the site gave it.
- [ ] The other themes are unchanged.
- [ ] No command: it is how a screen looks.
- [ ] Release notes.
