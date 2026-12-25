# 830 — A host says that this site needs attention

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** S · **Release:** to be decided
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

Those who asked say a design was agreed with the maintainer. It is not on a board here: one is drawn and approved before
this is built.

## To decide, when planned

- **How a host says it:** a handler of its own beside `state` and `between`, or a kind on what `between` answers.

## Acceptance criteria

- [ ] The design is approved, and the switcher is as drawn, in every theme and in High contrast.
- [ ] A host or an extension can say that this site needs attention, with a short message and a link.
- [ ] It shows as a badge in this site's half of the switcher, straight after its name: the message alone, with no icon.
- [ ] It stays with this site's name while the person is on the live side.
- [ ] With nothing to say, nothing is shown and no space is kept.
- [ ] The name opens this site as now, and the badge opens the place given, under the address rules of `between`.
- [ ] A screen reader hears the site's name with the message, and is told politely as it appears, changes or goes.
- [ ] The message is text, never markup, and is cut at a set length. In a narrow window the live site's name stays in view.
- [ ] It is asked for when `between` is, story `829`'s times included once that is built, with the same two seconds; a
      handler that fails says nothing.
- [ ] `between` without it looks and works as before.
- [ ] No command: it adds no operation.
- [ ] It is in the supported API and `docs/extensions.md`, "The live site", with unit tests and release notes.

## Not in it

Counts on sections or tabs, and more than one badge at once.
