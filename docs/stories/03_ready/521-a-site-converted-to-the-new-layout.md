# 521 — A site converted to the new layout

**Epic:** U — The Components tab · **Priority:** must · **Size:** M
**Depends on:** 520, 527

## Story

As someone upgrading a site, I want one command to move my types into the new layout, so
that I do not move files and rewrite imports by hand.

## Context

`520` reads content types from one folder tree, and `527` reads the other definitions from
`components/`. A site from before them keeps content types under `components/pages/`,
`blocks/` and `compositions/`, and the rest under `schema/`. Decided planning `520`: a hard
cut-over, so nothing reads the old layout once they ship. 0.93 converted definitions the same
way (story `507`): a command, and a refusal at start that names what is still in the old
format.

## What to build

- **A command** that moves each content type and its template into
  `components/content-types/`, and each data, media and member type, form and workflow
  into `components/`, keeping their sub-folders and naming each as `527` does
  (`.type.ts`, `.form.ts`). It rewrites the imports that name them as a move in the back office
  does (`file-moves.ts`). It says what it would do before doing it, and does nothing to a
  site already converted.
- **Two folders of the same name** under different kinds become one.
- **Two files that would land on the same path** stop the conversion, naming both.
- **A site still in the old layout is refused when it starts,** naming the folders and
  the command.
- **A bundle, a change or an extension in the old layout is refused,** naming the files,
  until it is made again.
- **The upgrade notes** say to convert before starting.

## To decide when planning

- What happens to a workspace open when the site is converted: converted with it, or
  merged or closed first.

## Acceptance criteria

- [ ] A site with types of all three kinds, in folders, converts, starts, and passes
      `types check`.
- [ ] Imports between templates, definitions and shared code are right afterwards.
- [ ] Running it twice changes nothing the second time.
- [ ] A clash of paths is refused with both files named, and nothing is moved.
- [ ] A site not converted is refused at start with the command to run.
- [ ] A bundle and an extension in the old layout are refused, naming the files.
