# 774 — New form joins an extension's type and function

**Epic:** J — Forms · **Priority:** could · **Size:** M · **Release:** after 1.0
**Depends on:** 747, 750

## Story

As someone who has installed an extension that works with forms, I want to make its form in one
step, so that I get a working form without writing the code that hands what is sent to the
extension.

## Context

Raised by the maintainer 2026-12-23, while story `752` was reviewed. Until 0.109.0 a form was a
description, which is data, and an extension could carry one. A form is a component over a type and
an action now (story `741`): its markup and its action run in the site's own process. An extension
runs in a process of its own, held to what it was granted
([`extensions.md`](../../extensions.md), "What runs where"), so it carries no form. The Bundle
Editor offers forms for a site bundle alone (story `752`).

What an extension does bring, since story `750`:

- a form's type, as any content type;
- kinds of field, drawn and checked in its process;
- functions, which an action calls and which run in the background.

What is left to the site is the form's file, which *New form* writes from a type (story `747`), and
an action that hands the entry to the extension's function. That action is a few lines nobody is
offered:

```ts
// components/actions/forms/newsletter.ts
import { formAction } from '@crombolo/crombolo/server'
import { signUp } from '../../content-types/signUp.type.ts'

export const send = formAction(signUp, async (entry, { site }) => {
  await site().extension('acme-newsletter').subscribe(entry)
  return entry.accept()
})
```

*New form* offers "Keep the entries" and the site's own actions for the type. This story has it
offer an extension's functions too, and write those lines.

## Decisions

Taken 2026-12-23.

1. **The extension brings the parts and the site joins them.** The form and its action are the
   site's files, written once by *New form*, and read by anyone. Two other ways were set aside:
   - **A form that runs in the extension's process,** drawn by it and sent to it. It stays
     sandboxed, but every answer goes straight to the extension and it draws its own markup on the
     site's pages: a new permission, a new way to draw and to post, and a review of
     [`extension-threat-model.md`](../../extension-threat-model.md). Possible, as components work so
     already, and worth a proposal of its own if this story proves too little.
   - **Installing copies a form into the site.** An extension would then write code that runs
     outside its sandbox, which is what the sandbox is for.
2. **The action written is the site's from then on.** A later release of the extension does not
   change it, and turning the extension off names the form, as it does today (story `750`).
3. **After 1.0.** Nothing a site has breaks without it.

Open, to settle when it is planned:

4. **How a function says it takes an entry.** A function takes whatever its author chose, so one
   written for something else would fail in the background with nobody told (story `751` left an
   extension's handlers unconverted for this reason). Only a function that declares it takes a
   form's entry is offered.
5. **Whether an extension may say which of its types goes with which function,** so that the back
   office can offer "its form" once it is installed, or whether the person picks both.
6. **What is handed over:** the entry as `site().http.post` sends one, sensitive answers left out
   unless the person asks for them, as a call written by hand.

## Design

*New form*'s Action list gains the functions, each under its extension's name. That changes the
board "Forms rework: screens for 0.109.0", *New form*: the change is drawn and approved when the
story is planned.

## Acceptance criteria

- [ ] An extension's function declares that it takes a form's entry, and `crombolo extension show`
      says which do.
- [ ] *New form* lists those functions under their extension's name, after the site's own actions,
      for a type the function can be handed. One whose extension is off, or not granted, is not
      listed.
- [ ] Choosing one writes the form's file and an action in `components/actions/forms/` that hands the
      entry to the function and accepts it. Both pass `crombolo components check` and
      `crombolo types check`, and nothing else of the site is changed.
- [ ] The form made is drawn, refused by the extension's own field's check, and sent; its entry is
      kept, and the function is called with it in the background, tried again as any is.
- [ ] Off the live site the function is listed and not run, as one called by hand.
- [ ] `crombolo forms new <name> --type <type> --function <extension>.<function>` does the same, here
      and with `--workspace`, with `-o json`; it is refused, saying why, for a function that takes
      no entry, an extension that is off, and with `--action` beside it. In the CLI reference, and
      run by a test.
- [ ] Turning the extension off, or removing it, names the form and asks, as today.
- [ ] `docs/forms.md` ("New form", "A function of an extension"), `docs/extensions.md` ("Fields and
      functions") and the release notes.
- [ ] Tests on SQLite and Postgres.
