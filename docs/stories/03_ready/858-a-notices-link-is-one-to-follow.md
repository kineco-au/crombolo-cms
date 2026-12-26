# 858 — A notice's link is one to follow

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** S · **Release:** 0.115.0
**Depends on:** —

## Story

As an editor told that something I published is not live, I want to follow the notice to where I can put it right, so that I am
not left reading an address I can't use.

## Context

Asked for on 2026-12-26 by people who host Crombolo. Story `395` lets a host leave a person a notice with a link. `shownAs` in
`packages/backoffice-host/plugin/notices.js` puts the address on the end of the words, as text: it can't be clicked, and a path
such as `/crombolo/section/work/site/boards?tab=publishing` means nothing to an editor.

`noticeLink` in `packages/server/src/served-api.ts` already refuses anything but a path or a web address. It accepts `http` as well
as `https`, and a path opening `/\`, which a browser may take for another site.

## Decisions

Approved by the maintainer, 2026-12-26, with board 13 of "Designs for 0.114.0":

- The notice offers its link as a button, and never shows the address.
- A back office path opens there without a reload. A web address opens in a new tab.
- The host may name the button with `linkLabel`, plain text and short. Without one it says *Open*.
- A notice with a link stays until it is closed. One without goes as it does today.
- **The host may give the heading,** as `headline`, plain text and short. Without one a success says *Live* and a failure *Not live
  yet*, as today. Keeping the two fixed was approved first, and changed the same day: a deployment waiting for someone to publish
  it was left as a success, and read "Live: Waiting for someone to publish it".
- **A third kind, `info`,** is for something to know or do that is neither a success nor a failure. It is in the neutral colour, and
  without a heading shows its message alone.

## Acceptance criteria

- [x] The design is approved: a notice with its button.
- [ ] A notice's link is a button, by keyboard and to a screen reader too, and its address is in none of the words.
- [ ] A back office path opens without a reload, held by the usual question where there are unsaved changes. A web address opens in
      a new tab that can't reach back.
- [ ] A path that could lead to another site is refused as the notice is left. `http` goes on being accepted.
- [ ] `linkLabel` is refused when too long, or given without a link. A host sending none goes on working.
- [ ] A notice with a link stays until it is closed.
- [ ] A notice may carry a `headline`, refused when too long, and be of the kind `info`, shown in the neutral colour in every theme.
- [ ] A host sending neither sees no change, and any other kind is refused as today.
- [ ] A server of the release before, running beside this one, shows a notice of either sort without failing.
- [ ] The message, the heading and the label are shown as text: no markup is taken from them.
- [ ] No command: a notice is left by a host, through the API, as in `395`.
- [ ] `docs/changes.md` says so, with tests and release notes.
